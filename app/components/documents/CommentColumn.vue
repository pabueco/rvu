<script setup lang="ts">
import { stackCardsAround } from '@core/views/commentStack'
import type { PlaceBox } from '~/composables/useCommentPlaces'
import type { MarkedComment } from '~/lib/documentAnnotations'
import { connectorPath } from './connector'

/** The comments beside the text, each level with its words and with a line to them. */
const props = defineProps<{
  comments: MarkedComment[]
  /** Where the places are, by `<comment id>/<index of the place>`. */
  places: ReadonlyMap<string, PlaceBox>
  /** It stays at its words, and the others make room. */
  selectedId: string | null
  /** Between the text and the cards. */
  gap: number
}>()
defineSlots<{ card(props: { id: string }): unknown }>()

const CARD_GAP = 8
/** The middle of a card's header, where its line arrives. */
const HEADER_MIDDLE = 22
/** From the text to the far side of the bar that goes with a band. */
const BAR_END = 25

const boxesOf = ({ id, places }: MarkedComment) =>
  places.flatMap((_place, index) => props.places.get(`${id}/${index}`) ?? [])

const middleOf = (box: PlaceBox) => (box.top + box.bottom) / 2

/** A card without its words in the text goes first. */
function wantedTop(comment: MarkedComment): number {
  const first = boxesOf(comment)[0]
  if (!first) return 0
  return Math.max(0, first.kind === 'words' ? middleOf(first) - HEADER_MIDDLE : first.top)
}

const heights = shallowRef(new Map<string, number>())
const elements = new Map<string, HTMLElement>()
const resized = new ResizeObserver(() => {
  heights.value = new Map([...elements].map(([id, element]) => [id, element.offsetHeight]))
})
onBeforeUnmount(() => resized.disconnect())

function track(id: string, element: Element | null) {
  const previous = elements.get(id)
  if (previous === element) return

  if (previous) resized.unobserve(previous)
  elements.delete(id)
  if (!(element instanceof HTMLElement)) return

  elements.set(id, element)
  resized.observe(element)
}

const cards = computed(() =>
  props.comments
    .map(comment => ({ key: comment.id, top: wantedTop(comment), height: heights.value.get(comment.id) ?? 0 }))
    .sort((a, b) => a.top - b.top),
)
const tops = computed(() => stackCardsAround(cards.value, CARD_GAP, props.selectedId))
const height = computed(() => Math.max(0, ...cards.value.map(card => tops.value.get(card.key)! + card.height)))

/** A line to whole blocks leaves their bar, level with the card where it can. */
function lineOf(comment: MarkedComment) {
  const boxes = boxesOf(comment)
  const y = (tops.value.get(comment.id) ?? 0) + HEADER_MIDDLE
  const from = boxes.map(box => (box.kind === 'words' ? middleOf(box) : Math.min(Math.max(y, box.top), box.bottom)))

  const onlyBlocks = boxes.every(box => box.kind === 'blocks')
  const fromX = (onlyBlocks ? BAR_END : 0) - props.gap
  const joinX = onlyBlocks ? fromX : -props.gap / 2

  return {
    id: comment.id,
    path: connectorPath(from, { x: 0, y }, fromX, joinX),
    selected: comment.id === props.selectedId,
  }
}
const lines = computed(() => props.comments.map(lineOf))
</script>

<template>
  <div class="relative" :style="{ height: `${height}px` }">
    <DocumentsCommentLines :lines="lines" />
    <!-- Unseen until it's measured, but there to take the focus. -->
    <div
      v-for="comment in comments"
      :key="comment.id"
      :ref="element => track(comment.id, element as Element | null)"
      class="absolute inset-x-0"
      :class="{ 'opacity-0': !heights.has(comment.id) }"
      :style="{ top: `${tops.get(comment.id) ?? 0}px` }"
    >
      <slot :id="comment.id" name="card" />
    </div>
  </div>
</template>
