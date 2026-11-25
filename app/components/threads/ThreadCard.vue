<script setup lang="ts">
import type { ThreadView } from '@core/domain/threadView'
import type { DraftStatus } from '@core/drafts/drafts'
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
}>()
const { selectedThreadKey, selection, openThread, openInPrView, markRead, markUnread, viewer, titleParser } =
  useWorkspace()

const selected = computed(() => selectedThreadKey.value === props.view.thread.key)

// Keyboard navigation can land outside the visible part of the list.
const button = ref<{ $el: HTMLElement } | null>(null)
watch(selected, isSelected => {
  if (isSelected) button.value?.$el.scrollIntoView({ block: 'nearest' })
})

const card = computed(() => threadCard(props.view, viewer.value?.login ?? '', titleParser.value, props.draft))

const menu = computed(() => [
  ...(selection.value.kind === 'folder'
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
      :open-on-host="resolvable"
      :hide-review-size="hideReviewSize"
      @click="openThread(view)"
    />
  </UContextMenu>
</template>
