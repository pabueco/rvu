<script setup lang="ts">
import { stateReason } from '@core/domain/changeUnderThread'
import { placeLabel } from '@core/domain/codeLocation'
import { threadForAgent } from '@core/domain/threadForAgent'
import { agoLabel, previewOf } from '@core/domain/preview'
import { buildThreadTimeline } from '@core/domain/threadTimeline'
import { isOutdated, type DiffThread } from '@core/views/diffComments'
import { plural } from '@core/domain/words'
import { openExternal } from '~/platform/tauri'
import { ADDRESSED_BADGE, AGENT_ICON } from '~/lib/badges'
import { keepMovedFocus } from '~/lib/keepMovedFocus'

/** `hasDraft`: the user's reply is waiting in it, which its collapsed row says. */
const props = defineProps<{ thread: DiffThread; collapsed: boolean; hasDraft: boolean }>()
const emit = defineEmits<{ toggle: [] }>()

const { snapshots, policy, hostNameOf, threadUrlFor } = useWorkspace()
const copy = useCopy()
const now = useNow(60_000)
const actionError = ref<string | null>(null)
const { openPanel } = useAgentQuestions()

const { verdicts } = useThreadChanges(() => props.thread.view.thread)
/** On a stack page, which PR the thread is on. */
const place = useStackPlace(() => props.thread.view.pr.key)
const outdated = computed(() => isOutdated(props.thread))

const timeline = computed(() => {
  const { view } = props.thread
  const snapshot = snapshots.value.get(view.pr.key)
  return snapshot ? buildThreadTimeline(snapshot, view.thread, policy.value) : []
})

/** The thread's messages, the user's pending ones included, without the pushes between them. */
const messages = computed(() => timeline.value.flatMap(item => (item.kind === 'message' ? [item] : [])))

/** The latest push that changed the code under the thread, as one folded line. Without one, there's no line. */
const change = computed(() => {
  for (const item of timeline.value.toReversed()) {
    if (item.kind !== 'pushes') continue
    const verdict = verdicts.value.get(item.key)
    if (verdict?.kind !== 'changed') continue

    return { actor: item.actor ?? 'Someone', ago: agoLabel(item.at, now.value, item.approx), hunk: verdict.hunk }
  }

  return null
})

/** Who started it, how it starts, and how many messages it has. */
const summary = computed(() => {
  const first = messages.value[0]?.event ?? null
  return {
    who: first?.actor?.login ?? props.thread.authors[0]?.login ?? 'ghost',
    words: previewOf(first?.body, 80),
    count: plural(messages.value.length, 'message'),
  }
})

/** The state's reason, and the lines, which the header doesn't show. */
const stateTip = computed(() => {
  const reason = stateReason(props.thread.view, verdicts.value.values())
  return props.thread.place ? `${reason}\n${placeLabel(props.thread.place)}` : reason
})

const isPending = computed(() => props.thread.view.state === 'pending')
const url = computed(() => threadUrlFor(props.thread.view))

const menu = computed(() => {
  const { view } = props.thread
  return [
    // In the menu, as a button would wrap the header of a card in the default column.
    [
      {
        label: 'Ask agent',
        icon: AGENT_ICON,
        onSelect: () => openPanel({ prKey: view.pr.key, subject: { kind: 'thread', threadKey: view.thread.key } }),
      },
    ],
    [
      {
        label: `Open on ${hostNameOf(view.pr.repo)}`,
        icon: 'i-lucide-external-link',
        onSelect: () => void openExternal(url.value),
      },
      { label: 'Copy link', icon: 'i-lucide-link', onSelect: () => void copy(url.value, 'link') },
      {
        label: 'Copy for agent',
        icon: 'i-lucide-bot',
        onSelect: () => void copy(threadForAgent(view), 'thread for an agent', { showText: false }),
      },
    ],
  ]
})
</script>

<template>
  <CommentCard :collapsed="collapsed" @toggle="emit('toggle')">
    <template #badges>
      <StackPlace v-if="place !== null" :place="place" :pr="thread.view.pr" />
      <AppTooltip :text="stateTip">
        <StateBadge :state="thread.view.state" class="shrink-0" />
      </AppTooltip>
      <UBadge
        v-if="outdated"
        label="Outdated"
        icon="i-lucide-history"
        variant="outline"
        color="neutral"
        class="shrink-0"
      />
      <UBadge v-if="collapsed && hasDraft" label="Your draft" color="draft" variant="soft" class="shrink-0" />
    </template>

    <template #summary>
      <span class="font-medium text-toned">{{ summary.who }}</span> {{ summary.words }}
      <span class="text-dimmed">· {{ summary.count }}</span>
    </template>

    <template #actions>
      <DetailThreadActions :view="thread.view" @error="actionError = $event" />
      <UDropdownMenu :items="menu" :content="{ align: 'end', onCloseAutoFocus: keepMovedFocus }">
        <UButton icon="i-lucide-ellipsis" variant="ghost" color="neutral" aria-label="More" />
      </UDropdownMenu>
    </template>

    <p v-if="actionError" class="px-3 pt-2 text-sm text-error select-text" role="alert">{{ actionError }}</p>

    <div class="message-list p-3">
      <DetailMessageItem
        v-for="item in messages"
        :key="item.key"
        :event="item.event"
        :view="thread.view"
        :counted="item.counted"
        :now="now"
      />
    </div>
    <UCollapsible v-if="change" class="px-3 pb-3">
      <UButton variant="link" color="neutral" size="xs" class="group p-0 text-xs text-muted">
        <UIcon name="i-lucide-chevron-right" class="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
        <span
          ><span class="font-medium text-toned">{{ change.actor }}</span> pushed</span
        >
        <span> · </span>
        <span>{{ change.ago }}</span>
        <span> · </span>
        <span :class="ADDRESSED_BADGE.text">changed the code here</span>
      </UButton>
      <template #content>
        <DetailDiffHunk class="mt-1.5" :hunk="change.hunk" :path="thread.path" :range="null" fold="start" />
      </template>
    </UCollapsible>
    <AgentThreadLines :thread-key="thread.view.thread.key" class="mx-3 mb-3" />
    <!-- Nobody else sees a pending thread, so there's nobody to answer. -->
    <DetailReplyBox v-if="!isPending" :view="thread.view" in-diff />
  </CommentCard>
</template>

<style scoped>
/* A thread's messages without the line: a diff comment shows no pushes or other events between them. */
.message-list > * + * {
  margin-top: 1rem;
}
.message-list > [data-collapsed] + [data-collapsed] {
  margin-top: 2px;
}
</style>
