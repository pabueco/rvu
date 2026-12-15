<script setup lang="ts">
import {
  addCodeBlockButtons,
  codeBlockToToggle,
  codeToCopy,
  highlightCodeBlocks,
  inlineCodeToCopy,
  toggleCodeBlock,
} from '~/platform/codeBlocks'
import {
  addVideoPlayers,
  freeLocalImages,
  imageToView,
  loadLocalImages,
  type LocalImage,
  type ViewableImage,
} from '~/platform/media'
import { sanitizeHtml } from '~/platform/sanitize'
import { shownThemeFor } from '~/lib/codeDisplay'

const props = defineProps<{
  html: string
  variant?: 'comment' | 'document'
  /** Shows images from disk. Only for text the user wrote or opened, never for a comment from someone else. */
  localImages?: boolean
}>()
const copy = useCopy()
const root = ref<HTMLElement | null>(null)
const clean = computed(() => sanitizeHtml(props.html))
const viewing = shallowRef<ViewableImage | null>(null)

const { codeDisplay } = usePreferences()
const colorMode = useColorMode()
const codeTheme = computed(() => shownThemeFor(codeDisplay.value, colorMode.value === 'light' ? 'light' : 'dark'))

const classes = computed(() => ({
  'markdown-comment': props.variant === 'comment',
  'markdown-document': props.variant === 'document',
  'code-theme-background': codeDisplay.value.themeBackground,
}))

// Both outlast the content, which is replaced whenever it changes, as when a document gets a comment.
const openedCode = new Set<string>()
const shownImages = new Map<string, LocalImage>()

/**
 * The buttons go first, as highlighting waits for the highlighter: added after it, they could land
 * twice on content `v-html` replaced in the meantime. Highlighting leaves them in place.
 */
function enhance() {
  if (!root.value) return
  addCodeBlockButtons(root.value, openedCode)
  addVideoPlayers(root.value)
  if (props.variant === 'document' || props.localImages) loadLocalImages(root.value, shownImages)
  highlight()
}

function highlight() {
  if (root.value) void highlightCodeBlocks(root.value, codeTheme.value)
}

// `v-html` only replaces the content when it changes, which takes the additions with it.
watch(clean, enhance, { flush: 'post' })
watch(codeTheme, highlight)
onMounted(enhance)
onUnmounted(() => freeLocalImages(shownImages))

function onClick(event: MouseEvent) {
  const target = event.target as Element
  // A comment shown between a document's blocks is markdown of its own.
  if (target.closest('.markdown-body') !== root.value) return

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
    toggleCodeBlock(block, openedCode)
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
  <div ref="root" class="markdown-body select-text" :class="classes" @click="onClick" v-html="clean" />
  <!-- eslint-enable vue/no-v-html -->
  <ImageViewer v-if="viewing" :image="viewing" @close="viewing = null" />
</template>
