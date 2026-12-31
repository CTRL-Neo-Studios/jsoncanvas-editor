<script setup lang="ts">
import { shallowRef, watchEffect } from 'vue'
import UDropdownMenu from '@nuxt/ui/components/DropdownMenu.vue'
import type { CanvasMenu } from '../composables/useCanvasInteraction'

/** A menu at a point in the canvas, opened by the canvas rather than a button. */
const props = defineProps<{ menu?: CanvasMenu }>()
const emit = defineEmits<{ close: [] }>()
/** Closed, it keeps its items and its place while it leaves. */
const shown = shallowRef<CanvasMenu>()
watchEffect(() => {
	if (props.menu) shown.value = props.menu
})

// Not modal, so nothing traps focus: an item can move it (Edit label focuses the label's editor) and it stays there.
const content = { side: 'bottom', align: 'start', sideOffset: 2, onCloseAutoFocus: (e: Event) => e.preventDefault() } as const
</script>

<template>
	<UDropdownMenu :open="!!menu" :modal="false" :items="shown?.items" :content="content" @update:open="open => open || emit('close')">
		<div class="jc-menu-anchor" :style="shown && { left: `${shown.x}px`, top: `${shown.y}px` }" />
	</UDropdownMenu>
</template>
