<script setup lang="ts">
import { computed, inject, ref } from 'vue'
import UButton from '@nuxt/ui/components/Button.vue'
import UInput from '@nuxt/ui/components/Input.vue'
import UModal from '@nuxt/ui/components/Modal.vue'
import { CANVAS_CONTENT } from '../composables/useCanvasContent'
import type { CanvasPrompt } from '../composables/useCanvasInteraction'

/** Asks for a value (a link card's URL); closing without submitting changes nothing. */
const props = defineProps<{ prompt: CanvasPrompt }>()
const emit = defineEmits<{ close: [] }>()
const { cancel, save } = inject(CANVAS_CONTENT)!.messages()
/** Closed first, gone once it has left the screen. */
const open = ref(true)

const value = ref(props.prompt.value)
const touched = ref(false)
const error = computed(() => (touched.value ? props.prompt.validate(value.value) : undefined))

function submit() {
	touched.value = true
	if (error.value || !open.value) return
	props.prompt.submit(value.value)
	open.value = false
}
</script>

<template>
	<UModal v-model:open="open" :title="prompt.title" @after:leave="emit('close')">
		<template #body>
			<form @submit.prevent="submit">
				<UInput v-model="value" autofocus class="jc-prompt-input" :color="error ? 'error' : undefined" @update:model-value="touched = false" />
				<p v-if="error" class="jc-prompt-error">
					{{ error }}
				</p>
			</form>
		</template>
		<template #footer>
			<UButton :label="cancel" color="neutral" variant="ghost" @click="open = false" />
			<UButton :label="save" @click="submit" />
		</template>
	</UModal>
</template>
