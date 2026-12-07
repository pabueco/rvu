<script setup lang="ts">
import {
  addCodeBlockButtons,
  codeBlockToToggle,
  codeToCopy,
  inlineCodeToCopy,
  toggleCodeBlock,
} from '~/platform/codeBlocks'
import { addVideoPlayers, imageToView, type ViewableImage } from '~/platform/media'
import { sanitizeHtml } from '~/platform/sanitize'

const props = defineProps<{ html: string; variant?: 'comment' }>()
const copy = useCopy()
const root = ref<HTMLElement | null>(null)
const clean = computed(() => sanitizeHtml(props.html))
const viewing = shallowRef<ViewableImage | null>(null)

function enhance() {
  if (!root.value) return
  addCodeBlockButtons(root.value)
  addVideoPlayers(root.value)
}

// `v-html` only replaces the content when it changes, which takes the additions with it.
watch(clean, enhance, { flush: 'post' })
onMounted(enhance)

function onClick(event: MouseEvent) {
  const target = event.target as Element
  const image = imageToView(target)
  if (image) {
    // Before the app sends the image's link to the browser.
    event.preventDefault()
    event.stopPropagation()
    viewing.value = image
    return
  }
  const block = codeBlockToToggle(target)
  if (block) {
    toggleCodeBlock(block)
    return
  }
  const button = target.closest('.code-copy')
  if (button) return void copy(codeToCopy(button), 'code', { showText: false })
  // Dragging across code to select part of it also ends in a click.
  if (window.getSelection()?.isCollapsed) void copy(inlineCodeToCopy(target), 'code', { showText: false })
}
</script>

<template>
  <!-- eslint-disable vue/no-v-html -- sanitized above -->
  <div
    ref="root"
    class="markdown-body select-text"
    :class="{ 'markdown-comment': variant === 'comment' }"
    @click="onClick"
    v-html="clean"
  />
  <!-- eslint-enable vue/no-v-html -->
  <ImageViewer v-if="viewing" :image="viewing" @close="viewing = null" />
</template>
