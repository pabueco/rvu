<script setup lang="ts">
import { COMMENT_COLUMN, commentLayoutFor } from '~/lib/codeDisplay'
import type { MarkedComment } from '~/lib/documentAnnotations'
import { selectionToSource, type PickedWords } from '~/platform/documentSelection'

/** A document's title and text with the comments on it, beside the text where there's room, else between its blocks. */
const props = defineProps<{
  documentId: string
  /** The markdown the HTML was rendered from. */
  text: string
  html: string
  title: string
  facts: string
  /** The comments the HTML was rendered with, in the text's order. */
  comments: MarkedComment[]
}>()

const { selectedId } = useDocumentComments()
const { documentReading, documentMarksHidden } = usePreferences()

const container = ref<HTMLElement | null>(null)
const article = ref<HTMLElement | null>(null)

/** Wider than beside code, as a band behind the text reaches into it and has its bar there. */
const GAP = 36
/** Prose reads well narrower than code, so the cards fit beside it in a smaller window. */
const MIN_TEXT_WIDTH = 460

// Kept without comments too, so starting one doesn't reflow the text under the cursor.
const width = useElementWidth(container)
const layout = computed(() =>
  commentLayoutFor(documentReading.value.comments, width.value, COMMENT_COLUMN.min, {
    gap: GAP,
    minWidth: MIN_TEXT_WIDTH,
  }),
)

/** Hidden, the column keeps its room, so the text doesn't move. */
const shownComments = computed(() => (documentMarksHidden.value ? [] : props.comments))

const places = useCommentPlaces(article, () => props.html)

/** One band behind all the blocks of a place, rather than one behind each with the text's gaps between them. */
const bands = computed(() =>
  shownComments.value.flatMap(comment =>
    comment.places.flatMap((_place, index) => {
      const key = `${comment.id}/${index}`
      const box = places.value.get(key)
      if (box?.kind !== 'blocks') return []

      return {
        key,
        selected: comment.id === selectedId.value,
        style: { top: `${box.top}px`, height: `${box.bottom - box.top}px` },
      }
    }),
  ),
)

/** Where each card goes between the blocks. Rendering the text anew replaces them, and the cards move along. */
const inlineSlots = shallowRef(new Map<string, Element>())

// After rendering, so the text's new marks are on the page.
watch(
  [article, () => props.html],
  ([element]) => {
    const slots = [...(element?.querySelectorAll<HTMLElement>('.doc-inline-comments') ?? [])]
    inlineSlots.value = new Map(slots.map(slot => [slot.dataset.comments!, slot]))
  },
  { flush: 'post', immediate: true },
)
watch(
  [article, () => props.html, selectedId],
  ([element, , selected]) => {
    for (const mark of element?.querySelectorAll<HTMLElement>('mark[data-comments]') ?? []) {
      mark.classList.toggle('selected', selected !== null && mark.dataset.comments!.split(' ').includes(selected))
    }
  },
  { flush: 'post', immediate: true },
)

const picked = shallowRef<PickedWords | null>(null)

function readSelection() {
  const selection = window.getSelection()
  if (!article.value || !selection || selection.isCollapsed) return

  const range = selection.getRangeAt(0).cloneRange()
  const source = selectionToSource(range, article.value, props.text)
  picked.value = source && { source, range }
}

/** A click inside a selection clears it only after the mouse is up. */
const onMouseUp = () => requestAnimationFrame(readSelection)

// Once words are picked, the keyboard can take in more or fewer of them.
function onSelectionChange() {
  if (picked.value) readSelection()
}
onMounted(() => document.addEventListener('selectionchange', onSelectionChange))
onBeforeUnmount(() => document.removeEventListener('selectionchange', onSelectionChange))

/** Selects the comment on the words clicked. Clicking again goes on to the next one there. */
function onTextClick(event: MouseEvent) {
  const target = event.target as Element
  if (documentMarksHidden.value) return
  // Dragging across the words also ends in a click, and a card in the text is no part of it.
  if (!window.getSelection()?.isCollapsed || target.closest('.doc-inline-comments')) return

  const commented = target.closest<HTMLElement>('[data-comments], [data-band]')
  const ids = (commented?.dataset.comments ?? commented?.dataset.band)?.split(' ')
  if (ids) selectedId.value = ids[(ids.indexOf(selectedId.value ?? '') + 1) % ids.length]!
}
</script>

<template>
  <div ref="container" class="flex items-start justify-center" :style="{ columnGap: `${GAP}px` }" @mouseup="onMouseUp">
    <article
      ref="article"
      class="text-column relative isolate min-w-0 flex-1"
      :class="{ 'marks-hidden': documentMarksHidden }"
      @click="onTextClick"
    >
      <div
        v-for="band in bands"
        :key="band.key"
        class="comment-band"
        :class="{ selected: band.selected }"
        :style="band.style"
      />
      <h1 class="title font-bold text-highlighted select-text">{{ title }}</h1>
      <p class="mt-2 mb-6 text-sm text-muted">{{ facts }}</p>
      <MarkdownBody :html="html" variant="document" />
    </article>

    <DocumentsCommentColumn
      v-if="layout.placement === 'beside'"
      class="shrink-0"
      :style="{ width: `${layout.column}px` }"
      :comments="shownComments"
      :places="places"
      :selected-id="selectedId"
      :gap="GAP"
    >
      <template #card="{ id }">
        <DocumentsCommentById :id="id" :document-id="documentId" />
      </template>
    </DocumentsCommentColumn>
    <template v-for="{ id } in shownComments" v-else :key="id">
      <Teleport v-if="inlineSlots.has(id)" :to="inlineSlots.get(id)">
        <DocumentsCommentById :id="id" :document-id="documentId" />
      </Teleport>
    </template>

    <DocumentsSelectionMenu v-if="picked" :document-id="documentId" :picked="picked" @close="picked = null" />
  </div>
</template>

<style scoped>
.text-column {
  max-width: var(--doc-width);
}
.title {
  font-family: var(--doc-heading-font);
  font-size: calc(var(--doc-size) * 2.25);
  line-height: 1.25;
}

/* Behind the text, a little past it on each side, with a bar toward the cards. */
.comment-band {
  position: absolute;
  z-index: -1;
  inset-inline: -12px;
  margin-top: -4px;
  padding-bottom: 8px;
  box-sizing: content-box;
  border-radius: 6px;
  background: color-mix(in oklab, var(--ui-draft) 9%, transparent);
}
.comment-band::after {
  content: '';
  position: absolute;
  inset-block: 2px;
  right: -13px;
  width: 3px;
  border-radius: 2px;
  background: color-mix(in oklab, var(--ui-draft) 55%, transparent);
}
.comment-band.selected {
  background: color-mix(in oklab, var(--ui-draft) 16%, transparent);
}
.comment-band.selected::after {
  background: var(--ui-draft);
}
</style>
