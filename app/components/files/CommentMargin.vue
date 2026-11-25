<script setup lang="ts">
import { stackCards } from '@core/views/commentStack'

/**
 * Cards beside the diff, each level with its lines. `anchor` is the empty annotation under
 * the first line of a card's range, or `top` for a card above the first hunk.
 */
const props = defineProps<{
  cards: { key: string; anchor: HTMLElement | 'top' | null }[]
  /** What the anchors are measured against, holding both the diff and this margin. */
  container: HTMLElement | null
}>()
defineSlots<{ card(props: { cardKey: string }): unknown }>()

const GAP = 8

const tops = shallowRef(new Map<string, number>())
const height = ref(0)
const cardElements = new Map<string, HTMLElement>()

/** The anchor sits under the line, so the card goes up by the diff's line height, which the anchor inherits. */
function wantedTop(anchor: HTMLElement, origin: number) {
  return Math.max(0, anchor.getBoundingClientRect().top - origin - parseFloat(getComputedStyle(anchor).lineHeight))
}

function measure() {
  const container = props.container
  if (!container) return
  const origin = container.getBoundingClientRect().top
  // A card whose anchor isn't drawn yet waits, rather than showing at the wrong lines. It
  // stays focusable meanwhile, so a comment just started can take the cursor. Cards
  // above the first hunk come first, and a stable sort keeps them that way.
  const wanted = props.cards
    .flatMap(({ key, anchor }) =>
      anchor
        ? [
            {
              key,
              top: anchor === 'top' ? 0 : wantedTop(anchor, origin),
              height: cardElements.get(key)?.offsetHeight ?? 0,
            },
          ]
        : [],
    )
    .sort((a, b) => a.top - b.top)
  const stacked = stackCards(wanted, GAP)
  tops.value = stacked
  height.value = Math.max(0, ...wanted.map(card => stacked.get(card.key)! + card.height))
}

let frame = 0
function scheduleMeasure() {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(measure)
}

const sizes = new ResizeObserver(scheduleMeasure)

function track(key: string, element: Element | null) {
  const previous = cardElements.get(key)
  if (previous === element) return
  if (previous) sizes.unobserve(previous)
  if (element instanceof HTMLElement) {
    cardElements.set(key, element)
    sizes.observe(element)
  } else cardElements.delete(key)
}

watch(
  () => props.container,
  (container, previous) => {
    if (previous) sizes.unobserve(previous)
    if (container) sizes.observe(container)
  },
  { immediate: true },
)
watch(() => props.cards, scheduleMeasure, { flush: 'post', immediate: true })

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  sizes.disconnect()
})
</script>

<template>
  <div class="relative" :style="{ height: `${height}px` }">
    <div
      v-for="card in cards"
      :key="card.key"
      :ref="element => track(card.key, element as Element | null)"
      class="absolute inset-x-0"
      :class="{ 'opacity-0': !tops.has(card.key) }"
      :style="{ top: `${tops.get(card.key) ?? 0}px` }"
    >
      <slot name="card" :card-key="card.key" />
    </div>
  </div>
</template>
