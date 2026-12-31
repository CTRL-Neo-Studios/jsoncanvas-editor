// @vitest-environment happy-dom
import { effectScope, nextTick, ref, shallowRef } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { JSONCanvas, JSONCanvasNode } from '../src/runtime/core'
import { useCanvasEditor, type CanvasEditor } from '../src/runtime/vue/composables/useCanvasEditor'

/** How far every movement is; `undefined`: over. */
let progress: number | undefined = 0
let frames: Array<() => void> = []
const frame = () => frames.splice(0).forEach(f => f())

const card = (id: string, x: number): JSONCanvasNode => ({ id, type: 'text', text: id, x, y: 0, width: 100, height: 50 })
const doc = (...xs: number[]): JSONCanvas => ({
	nodes: xs.map((x, i) => card('abc'[i]!, x)),
	edges: xs.length > 1 ? [{ id: 'e', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' }] : [],
})

let editor: CanvasEditor, canvas: HTMLElement
const scope = effectScope()
const boxOf = (key: string) => editor.scene.value.byKey.get(key)!.box.minX
const parts = () => canvas.querySelectorAll('.jc-world > *').length

beforeEach(() => {
	progress = 0
	frames = []
	vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f))
	vi.stubGlobal('cancelAnimationFrame', () => (frames = []))
	vi.stubGlobal('KeyframeEffect', class { getComputedTiming = () => ({ progress }) })
	vi.stubGlobal('Animation', class {
		playState = 'idle'
		constructor(public effect: unknown) {}
		play() {
			Object.defineProperty(this, 'playState', { get: () => (progress === undefined ? 'finished' : 'running') })
		}
	})
	Object.assign(HTMLElement.prototype, { animate: () => ({ pause() {}, play() {} }) })
	canvas = document.createElement('div')
	canvas.style.setProperty('--jc-enter', '220ms')
	canvas.style.setProperty('--jc-exit', '180ms')
	canvas.innerHTML = '<div class="jc-world"><div class="jc-node" data-key="a"></div><div class="jc-node" data-key="b"></div></div>'
	document.body.append(canvas)
	const model = shallowRef(doc(0, 200)), el = ref<HTMLElement | null>(null)
	scope.run(() => {
		editor = useCanvasEditor(el, {
			canvas: () => model.value, onChange: d => (model.value = d), wheelBehavior: () => 'pan',
			zoomBreakpointOffset: () => 0, initialViewport: () => undefined, onViewportSettled: () => {},
		})
	})
	el.value = canvas
	Object.assign(editor.viewport.size, { width: 1000, height: 800 })
})
afterEach(() => {
	canvas.remove()
	vi.unstubAllGlobals()
})

it('draws a card and its edge on their way, while the document has the end at once', () => {
	editor.commit(doc(100, 200))
	const start = () => editor.scene.value.edgeByKey.get('e')!.shape.start.x
	expect(editor.canvas.value.nodes![0]!.x).toBe(100)
	expect(boxOf('a')).toBe(0)
	const from = start()
	progress = 0.5
	frame()
	expect([boxOf('a'), boxOf('b')]).toEqual([50, 200])
	expect(start()).toBe(from + 50)
	progress = undefined
	frame()
	expect(boxOf('a')).toBe(100)
	expect(start()).toBe(from + 100)
})

it('turns around from where a card is, and is in its place as soon as it\'s settled', () => {
	editor.commit(doc(100, 200))
	progress = 0.4
	frame()
	// As a press does, before an undo.
	editor.settle()
	expect(boxOf('a')).toBe(100)
	editor.undo()
	expect(editor.canvas.value.nodes![0]!.x).toBe(0)
	expect(boxOf('a')).toBe(40)
})

it('doesn\'t move what a drag has carried there already, and takes it back when that\'s cancelled', () => {
	editor.moving.value = { nodes: new Set(['a']), edges: new Set() }
	editor.moveDelta.value = { x: 100, y: 0 }
	editor.commit(doc(100, 200))
	editor.moving.value = undefined
	expect(boxOf('a')).toBe(100)

	const before = editor.canvas.value
	editor.preview(doc(300, 200))
	expect(boxOf('a')).toBe(300)
	editor.preview(before)
	expect(boxOf('a')).toBe(300)
	progress = undefined
	frame()
	expect(boxOf('a')).toBe(100)
})

it('keeps a picture of a deleted card while it fades, without what finds a card', async () => {
	editor.commit(doc(0))
	canvas.querySelector('[data-key="b"]')!.remove()
	await nextTick()
	expect(parts()).toBe(2)
	expect(canvas.querySelectorAll('[data-key]').length).toBe(1)
	// Back before it's gone.
	editor.undo()
	canvas.firstElementChild!.insertAdjacentHTML('beforeend', '<div class="jc-node" data-key="b"></div>')
	await nextTick()
	expect(parts()).toBe(2)
})
