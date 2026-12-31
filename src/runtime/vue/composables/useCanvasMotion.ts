import { nextTick, onScopeDispose, shallowRef, type Ref, type ShallowRef } from 'vue'
import type { BBox } from '../../core'
import type { Scene, SceneEdge, SceneNode } from './useCanvasEditor'

/** What's drawn of the canvas, and where, at one moment. */
export interface Shown {
	scene: Scene
	nodes: SceneNode[]
	edges: SceneEdge[]
	/** Where a card is drawn: carried by a drag, or on its way. */
	at: (n: SceneNode) => BBox
}

export interface CanvasMotion {
	/** Cards on their way to where the document has them, by key: where they're drawn meanwhile. */
	drawn: ShallowRef<ReadonlyMap<string, BBox> | undefined>
	/** Another document is about to be drawn; the page still shows the last one. */
	change: (was: Shown, now: Shown) => void
	/** Puts the cards where the document has them, at once: before anything is done with them. */
	settle: () => void
}

/** `shortcut:` more than this many at a time change at once; raise it if a wait of a few frames is fine there. */
const MOST = 200
/** How small something is that isn't there yet. */
const SMALL = 0.9

/** The canvas's times (`--jc-enter`, `--jc-exit`, `--jc-ease`); 0 without its stylesheet, or for less motion. */
export function motionTimes(el: Element) {
	const style = getComputedStyle(el)
	const ms = (name: string) => {
		const value = style.getPropertyValue(name).trim()
		return (Number.parseFloat(value) || 0) * (value.endsWith('ms') ? 1 : 1000)
	}
	return { enter: ms('--jc-enter'), exit: ms('--jc-exit'), easing: style.getPropertyValue('--jc-ease').trim() || 'ease-out' }
}

/** Runs `frames` from the first frame there is: drawing what comes with them can take as long as they do. */
export function play(el: Element, frames: PropertyIndexedKeyframes, duration: number, easing: string): Animation {
	const animation = el.animate(frames, { duration, easing })
	animation.pause()
	requestAnimationFrame(() => animation.play())
	return animation
}

const same = (a: BBox, b: BBox) => a.minX === b.minX && a.minY === b.minY && a.maxX === b.maxX && a.maxY === b.maxY
const between = (a: BBox, b: BBox, t: number): BBox => ({
	minX: a.minX + (b.minX - a.minX) * t,
	minY: a.minY + (b.minY - a.minY) * t,
	maxX: a.maxX + (b.maxX - a.maxX) * t,
	maxY: a.maxY + (b.maxY - a.maxY) * t,
})

/**
 * Moves the canvas from one document to the next, both ways: cards glide to other places with their edges, what comes
 * fades and grows in, what goes stays as a picture until it has faded. A drag has shown its result already, so nothing
 * moves when it's dropped.
 */
export function useCanvasMotion(el: Readonly<Ref<HTMLElement | null>>): CanvasMotion {
	const drawn = shallowRef<ReadonlyMap<string, BBox>>()
	/** Where cards were when they were settled in this frame: what's done next goes on from there. */
	let last: ReadonlyMap<string, BBox> | undefined
	const leaving = new Map<string, Element[]>()
	let frameId = 0

	const partsOf = (world: Element, key: string) => {
		const k = CSS.escape(key)
		return [...world.querySelectorAll<HTMLElement | SVGElement>(`[data-key="${k}"], [data-edge="${k}"], [data-arrow="${k}"]`)]
	}
	/** Fades, and grows if it's a card (the others have a transform of their own). */
	const frames = (part: Element, from: number, to: number): PropertyIndexedKeyframes => ({
		opacity: [from, to],
		...(part.matches('.jc-node') && { scale: [from, to].map(o => String(SMALL + (1 - SMALL) * o)) }),
	})
	const opacityOf = (part: Element | undefined) => (part ? Number(getComputedStyle(part).opacity) : 0)
	function forget(key: string) {
		leaving.get(key)?.forEach(part => part.remove())
		leaving.delete(key)
	}

	function settle() {
		if (!drawn.value) return
		cancelAnimationFrame(frameId)
		last = drawn.value
		drawn.value = undefined
		requestAnimationFrame(() => (last = undefined))
	}

	function glide(from: Map<string, BBox>, to: Map<string, BBox>, duration: number, easing: string) {
		// Nothing but a clock with the theme's curve: cards and edges are drawn by it together, as in a drag.
		const clock = new Animation(new KeyframeEffect(null, null, { duration, easing }))
		drawn.value = from
		const step = () => {
			if (clock.playState === 'idle') clock.play()
			const t = clock.effect!.getComputedTiming().progress
			if (t === null || t === undefined) {
				if (clock.playState !== 'finished') return void (frameId = requestAnimationFrame(step))
				drawn.value = undefined
				return
			}
			drawn.value = new Map([...from].map(([key, box]) => [key, between(box, to.get(key)!, t)]))
			frameId = requestAnimationFrame(step)
		}
		frameId = requestAnimationFrame(step)
	}

	function change(was: Shown, now: Shown) {
		const world = el.value?.querySelector('.jc-world')
		if (!world || document.hidden) return
		const { enter, exit, easing } = motionTimes(el.value!)
		if (!(enter > 0)) return

		const from = new Map<string, BBox>(), to = new Map<string, BBox>()
		// Seen before or after; the others can be there at once.
		const seen = new Set([...was.nodes, ...now.nodes].map(n => n.key))
		for (const { key, box } of now.scene.nodes) {
			const before = seen.has(key) ? was.scene.byKey.get(key) : undefined
			const at = before && (last?.get(key) ?? was.at(before))
			if (!at || same(at, box)) continue
			from.set(key, at)
			to.set(key, box)
		}
		cancelAnimationFrame(frameId)
		if (from.size && from.size <= MOST) glide(from, to, enter, easing)
		else drawn.value = undefined

		const has = ({ byKey, edgeByKey }: Scene, key: string) => byKey.has(key) || edgeByKey.has(key)
		const come = [...now.nodes, ...now.edges].filter(({ key }) => !has(was.scene, key))
		const go = [...was.nodes, ...was.edges].filter(({ key }) => !has(now.scene, key))
		if (!come.length && !go.length) return
		// Dropped, something was there already: an edge as it is, a card as the box it was carried in.
		const edgeShown = world.querySelector('.jc-dragged-edge:not(.jc-hand-leave-active)') ? 1 : 0, cardShown = world.querySelector('.jc-ghost') ? 0.4 : 0

		interface Picture { key: string, part: Element, picture: Element, next: Element | null, parent: Element, from: number }
		const pictures: Picture[] = go.length > MOST ? [] : go.flatMap(({ key }) => partsOf(world, key).map((part) => {
			const picture = part.cloneNode(true) as HTMLElement | SVGElement
			for (const name of ['data-key', 'data-id', 'data-edge', 'data-arrow']) picture.removeAttribute(name)
			// They'd load again, and an edge's band would take the pointer.
			picture.querySelectorAll('iframe, video, audio, .jc-edge-hit').forEach(e => e.remove())
			if (picture instanceof HTMLElement) picture.inert = true
			return { key, part, picture, next: part.nextElementSibling, parent: part.parentElement!, from: opacityOf(part) }
		}))
		void nextTick(() => {
			const pictureOf = new Map(pictures.map(p => [p.part, p.picture]))
			// From the last to the first, each finds the neighbour it had.
			for (const { key, picture, next, parent, from } of pictures.toReversed()) {
				const before = next && (next.isConnected ? next : pictureOf.get(next))
				parent.insertBefore(picture, before?.parentElement === parent ? before : null)
				leaving.set(key, [...leaving.get(key) ?? [], picture])
				const animation = play(picture, frames(picture, from, 0), exit, easing)
				animation.onfinish = animation.oncancel = () => {
					picture.remove()
					if (leaving.get(key)?.includes(picture)) leaving.delete(key)
				}
			}
			if (come.length > MOST) return come.forEach(({ key }) => forget(key))
			for (const { key } of come) {
				// Undone while it was going, it turns around.
				const from = Math.max(now.scene.edgeByKey.has(key) ? edgeShown : cardShown, opacityOf(leaving.get(key)?.[0]))
				forget(key)
				if (from < 1) for (const part of partsOf(world, key)) play(part, frames(part, from, 1), enter, easing)
			}
		})
	}

	onScopeDispose(() => cancelAnimationFrame(frameId))
	return { drawn, change, settle }
}
