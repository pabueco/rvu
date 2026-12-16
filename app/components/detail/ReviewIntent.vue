<script setup lang="ts">
import type { ThreadView } from '@core/domain/threadView'
import type { ReviewVerdict } from '@core/domain/types'
import type { FileComment } from '@core/views/fileComments'
import { REVIEW_VERDICTS } from '~/lib/badges'
import type { Segment } from '../SegmentedControl.vue'

/** Whether the main thread's reply is a comment or a review, and with which verdict. */
const props = defineProps<{
  view: ThreadView
  review: ReviewVerdict | null
  /** Comments already in the viewer's pending review, which go out with the review. */
  pendingComments: FileComment[]
  /** While it's being sent, what goes out can't change. */
  disabled?: boolean
}>()

const { setReview } = useDrafts()

type Intent = 'comment' | 'review'
const intents = computed<Segment<Intent>[]>(() => [
  { label: 'Comment', value: 'comment', disabled: props.disabled },
  { label: 'Review', value: 'review', tooltip: 'Review the PR', shortcut: 'reviewComment', disabled: props.disabled },
])
const intent = computed<Intent>(() => (props.review ? 'review' : 'comment'))

const verdict = computed(() => REVIEW_VERDICTS.find(v => v.value === props.review) ?? null)
const verdictMenu = computed(() => [
  REVIEW_VERDICTS.map(option => ({
    label: option.label,
    icon: option.icon,
    ui: { itemLeadingIcon: option.color === 'neutral' ? undefined : option.text },
    type: 'checkbox' as const,
    checked: option.value === props.review,
    onSelect: () => setReview(props.view, option.value),
  })),
])

const verdictMenuOpen = ref(false)

// A review starts as a plain one, as its shortcut does, and asks for its verdict right away.
// The verdict's button only exists once the draft is a review, so the menu opens after that.
async function pick(next: Intent) {
  if (next === 'comment') {
    await setReview(props.view, null)
    return
  }
  await setReview(props.view, 'comment')
  await nextTick()
  verdictMenuOpen.value = true
}
</script>

<template>
  <SegmentedControl :model-value="intent" :items="intents" aria-label="Comment or review" @update:model-value="pick" />

  <UDropdownMenu v-if="verdict" v-model:open="verdictMenuOpen" :items="verdictMenu" :content="{ align: 'start' }">
    <UButton
      :label="verdict.label"
      :icon="verdict.icon"
      trailing-icon="i-lucide-chevron-down"
      :aria-label="`Verdict: ${verdict.label}`"
      :color="verdict.color"
      variant="soft"
      :disabled="disabled"
    />
  </UDropdownMenu>

  <template v-if="pendingComments.length">
    <span class="text-dimmed" aria-hidden="true">·</span>
    <DetailPendingComments :comments="pendingComments" />
  </template>
</template>
