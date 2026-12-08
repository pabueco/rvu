<script setup lang="ts">
import type { ThreadView } from '@core/domain/threadView'
import type { DraftStatus } from '@core/drafts/drafts'
import { stackPosition } from '@core/views/stacks'
import { threadCard } from '@core/views/threadCard'

const props = defineProps<{
  view: ThreadView
  /** For a card outside a PR's own list, which can't otherwise say which PR it's on. */
  withTitle: boolean
  now: number
  dimmed?: boolean
  draft?: DraftStatus
  /** For a card outside the state sections, which can't otherwise say its state. */
  showState?: boolean
  /** Done here, but not resolved on the host yet. */
  resolvable?: boolean
  /** For a card under its PR's header, which already says how big the PR is. */
  hideReviewSize?: boolean
  /** In a list sorted by how long threads wait, the time is that wait. */
  waitingTime?: boolean
}>()
const {
  selectedThreadKey,
  selection,
  selectedStack,
  openThread,
  openInPrView,
  markRead,
  markUnread,
  viewer,
  titleParser,
  hostNameOf,
} = useWorkspace()

const selected = computed(() => selectedThreadKey.value === props.view.thread.key)

/** Done here but not on the host, so the card says where it's still open. */
const stillOpenOn = computed(() => (props.resolvable ? hostNameOf(props.view.pr.repo) : undefined))

const button = ref<{ $el: HTMLElement } | null>(null)
useScrollIntoView(button, () => selected.value)

const card = computed(() =>
  threadCard(
    props.view,
    viewer.value?.login ?? '',
    titleParser.value,
    props.draft,
    props.waitingTime ? 'waiting' : 'activity',
  ),
)

/** On a stack page, the PR's place in the stack tells which PR a thread is on. */
const place = computed(() => {
  if (selection.value.kind !== 'stack' || !selectedStack.value) return null

  return stackPosition(selectedStack.value, props.view.pr.key)?.place ?? null
})

const menu = computed(() => [
  ...(selection.value.kind !== 'pr'
    ? [[{ label: 'Open in PR view', icon: 'i-lucide-git-pull-request', onSelect: () => void openInPrView(props.view) }]]
    : []),
  [
    props.view.unread
      ? { label: 'Mark as read', icon: 'i-lucide-mail-open', onSelect: () => void markRead(props.view) }
      : { label: 'Mark as unread', icon: 'i-lucide-mail', onSelect: () => void markUnread(props.view) },
  ],
])
</script>

<template>
  <UContextMenu :items="menu">
    <ThreadsThreadCardButton
      ref="button"
      :card="card"
      :with-title="withTitle"
      :now="now"
      :selected="selected"
      :dimmed="dimmed"
      :show-state="showState"
      :still-open-on="stillOpenOn"
      :hide-review-size="hideReviewSize"
      @click="openThread(view)"
    >
      <template v-if="place !== null" #place>
        <StackPlace :place="place" :pr="view.pr" />
      </template>
    </ThreadsThreadCardButton>
  </UContextMenu>
</template>
