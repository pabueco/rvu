<script setup lang="ts">
import { addCodeCopyButtons, codeToCopy, inlineCodeToCopy } from '~/platform/codeBlocks'
import { sanitizeHtml } from '~/platform/sanitize'

const props = defineProps<{ html: string }>()
const copy = useCopy()
const root = ref<HTMLElement | null>(null)
const clean = computed(() => sanitizeHtml(props.html))

// `v-html` only replaces the content when it changes, which takes the buttons with it.
watch(clean, () => { if (root.value) addCodeCopyButtons(root.value) }, { flush: 'post' })
onMounted(() => { if (root.value) addCodeCopyButtons(root.value) })

function onClick(event: MouseEvent) {
  const target = event.target as Element
  const button = target.closest('.code-copy')
  if (button) return void copy(codeToCopy(button), 'code', { showText: false })
  // Dragging across code to select part of it also ends in a click.
  if (window.getSelection()?.isCollapsed) void copy(inlineCodeToCopy(target), 'code', { showText: false })
}
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- sanitized above -->
  <div ref="root" class="markdown-body select-text" @click="onClick" v-html="clean" />
</template>
