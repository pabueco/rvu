<script setup lang="ts">
import { sameLogin } from '@core/domain/threadState'
import { plural } from '@core/domain/words'
import type { ActivityLine } from '@core/views/activityLines'
import { ACTIVITY_ACTION_TEXT } from '~/lib/badges'
import { clockTime } from '~/lib/time'

// One thing that happened: who did what and when, in a row that opens it, and below it
// what they said. A review shows its first comments, lists the rest on hover, and shows
// them in place on click. While
// following one PR, J and K highlight lines rather than entries. It's the page's content,
// so it's at the content's size, with its time a step down.
const props = defineProps<{ line: ActivityLine; highlighted?: boolean }>()

/** A review shows this many of its comments in full. */
const SHOWN_COMMENTS = 2

const { viewer, snapshots } = useWorkspace()
const { openLine, openComment } = useActivityPage()

const name = computed(() => {
  const { actor } = props.line
  if (!actor) return 'Someone'
  return viewer.value && sameLogin(actor.login, viewer.value.login) ? 'You' : actor.login
})
const bot = computed(() => props.line.actor?.kind === 'bot')
const actionClass = computed(() => ACTIVITY_ACTION_TEXT[props.line.kind] ?? 'text-muted')
const time = computed(() => clockTime(props.line.at))

const review = computed(() => (props.line.kind === 'review' ? props.line : null))
const commentCount = computed(() =>
  review.value?.comments.length ? plural(review.value.comments.length, 'comment') : null,
)
/** The viewer showed every comment of the review here. */
const allShown = ref(false)
const shownComments = computed(() => {
  const comments = review.value?.comments ?? []
  return allShown.value ? comments : comments.slice(0, SHOWN_COMMENTS)
})
const hiddenIds = computed(() =>
  (review.value?.comments ?? []).slice(shownComments.value.length).map(comment => comment.event.id),
)

/** Shows the rest, then hides them again. A review with no more than it shows needs neither. */
const moreLabel = computed(() => {
  if ((review.value?.comments.length ?? 0) <= SHOWN_COMMENTS) return null
  return allShown.value ? 'Show fewer comments' : plural(hiddenIds.value.length, 'more comment')
})

const stats = computed(() => (props.line.kind === 'request' ? props.line.stats : null))

/** Each place with its PR, for the tooltip. A PR no longer kept has none to show. */
const places = computed(() =>
  (props.line.span?.places ?? []).flatMap(({ prKey, place }) => {
    const pr = snapshots.value.get(prKey)?.pr
    return pr ? [{ prKey, place, pr }] : []
  }),
)

/** Three or more places in a row read as their ends, "#1 – #22", so a restack stays one short line. */
const placeRun = computed(() => {
  const list = places.value
  const inRow = list.every((item, index) => index === 0 || item.place === list[index - 1]!.place + 1)
  if (list.length < 3 || !inRow) return null
  return { first: list[0]!, last: list.at(-1)! }
})

const root = ref<HTMLElement | null>(null)
useScrollIntoView(root, () => props.highlighted, { onAppear: false })
</script>

<template>
  <div ref="root">
    <button
      type="button"
      class="flex w-full cursor-pointer items-center gap-2 rounded-md py-0.5 text-left hover:bg-elevated/50 focus-visible:outline-2 focus-visible:outline-primary/50"
      :class="{ 'list-item-selected': highlighted }"
      @click="openLine(line)"
    >
      <DetailMessageAvatar :actor="line.actor" size="row" />
      <UnreadDot v-if="line.unread" />
      <span class="flex min-w-0 items-center gap-1.5">
        <span class="shrink-0 text-toned">{{ name }}</span>
        <InlineTag v-if="bot" class="shrink-0 text-muted">bot</InlineTag>
        <DetailReviewBadge v-if="review?.reviewState" :state="review.reviewState" />
        <span v-if="line.action" class="truncate" :class="actionClass">{{ line.action }}</span>
        <template v-if="commentCount">
          <span class="text-dimmed">·</span>
          <span class="shrink-0 text-muted">{{ commentCount }}</span>
        </template>
        <template v-if="stats">
          <span class="text-dimmed">·</span>
          <PrStats :stats="stats" class="shrink-0 text-sm text-muted" />
        </template>
      </span>

      <!-- Only the room who and what leave, so places wrap before that text gives way. -->
      <span class="flex grow basis-0 items-center justify-end gap-1 ps-3">
        <span v-if="placeRun" class="flex items-center gap-1">
          <StackPlace :place="placeRun.first.place" :pr="placeRun.first.pr" />
          <span class="text-dimmed">–</span>
          <StackPlace :place="placeRun.last.place" :pr="placeRun.last.pr" />
        </span>
        <span v-else-if="places.length" class="flex flex-wrap justify-end gap-1">
          <StackPlace v-for="place in places" :key="place.prKey" :place="place.place" :pr="place.pr" />
        </span>
        <span class="ms-1 shrink-0 text-sm text-dimmed tabular-nums">{{ time }}</span>
      </span>
    </button>

    <div v-if="line.kind === 'comment' || review" class="space-y-1.5 ps-6.5 pt-1">
      <ActivitySaid
        v-if="line.kind === 'comment'"
        :event="line.event"
        :comment="line"
        @open="openComment(line.prKey, line)"
      />
      <template v-if="review">
        <ActivitySaid v-if="review.event?.bodyHtml" :event="review.event" />
        <ActivitySaid
          v-for="comment in shownComments"
          :key="comment.event.id"
          :event="comment.event"
          :comment="comment"
          @open="openComment(line.prKey, comment)"
        />
        <DetailInlineCommentsPopover
          v-if="moreLabel"
          :pr-key="line.prKey"
          :review-ids="review.reviewIds"
          :only="hiddenIds"
        >
          <UButton
            :label="moreLabel"
            variant="link"
            color="neutral"
            class="px-0"
            :aria-expanded="allShown"
            @click="allShown = !allShown"
          />
        </DetailInlineCommentsPopover>
      </template>
    </div>
  </div>
</template>
