<script setup lang="ts">
import { addCodeCopyButtons, codeToCopy } from '~/platform/codeBlocks'
import { sanitizeHtml } from '~/platform/sanitize'

const props = defineProps<{ html: string }>()
const copy = useCopy()
const root = ref<HTMLElement | null>(null)
const clean = computed(() => sanitizeHtml(props.html))

// `v-html` only replaces the content when it changes, which takes the buttons with it.
watch(clean, () => { if (root.value) addCodeCopyButtons(root.value) }, { flush: 'post' })
onMounted(() => { if (root.value) addCodeCopyButtons(root.value) })

function onClick(event: MouseEvent) {
  const button = (event.target as Element).closest('.code-copy')
  if (button) void copy(codeToCopy(button), 'code', { showText: false })
}
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- sanitized above -->
  <div ref="root" class="markdown-body select-text" @click="onClick" v-html="clean" />
</template>
