<script setup lang="ts">
import { DISMISS_REASONS, sectionOf, type DismissReason, type Finding } from '@core/agents/findings'
import { pathWithLines, sideLines } from '@core/domain/codeLocation'
import { isAuthor } from '@core/domain/roles'
import { decisionLine, REASON_LABELS, threadName } from '@core/views/findingList'
import { DISMISS_REASON_BADGES, DRAFT_BADGES, FINDING_DECISION_BADGES } from '~/lib/badges'

/** What to do with a finding, under the Ask box: decide on it, or see what was decided and undo it. */
const props = defineProps<{ finding: Finding }>()

const { handoffState, toggleAgree, toggleDismiss, toggleComment, setReason, undo, copyForAgent } = useAgentFindings()
const { continueInTerminal, sessionCommandOf } = useAgentReviews()
const { snapshots, viewer, findThread, openThread } = useWorkspace()
const { reveal } = useFiles()
const attempt = useAttempt()

const section = computed(() => sectionOf(props.finding))
const handoff = computed(() => handoffState(props.finding))
const line = computed(() => decisionLine(props.finding, handoff.value))

const ownPr = computed(() => {
  const pr = snapshots.value.get(props.finding.prKey)?.pr
  return !!pr && !!viewer.value && isAuthor(pr, viewer.value)
})
const canContinue = computed(() => sessionCommandOf(props.finding.found.reviewId) !== null)

/** The thread the finding repeats, which a reply goes in. */
const thread = computed(() => {
  const view = props.finding.threadKey ? findThread(props.finding.threadKey) : null
  return view && { view, name: threadName(view, viewer.value?.login ?? null) }
})
const commentLabel = computed(() => (thread.value ? `Reply in ${thread.value.name}` : 'Comment on the PR'))
const commentIcon = computed(() => (thread.value ? 'i-lucide-message-square-reply' : 'i-lucide-message-square-plus'))

const lineBadge = computed(() => {
  const { decision } = props.finding
  if (decision?.kind === 'dismissed') return FINDING_DECISION_BADGES.dismissed
  if (decision?.handoff?.kind === 'terminal') return FINDING_DECISION_BADGES.terminal
  if (decision?.handoff?.kind === 'copy') return FINDING_DECISION_BADGES.copy
  return FINDING_DECISION_BADGES.agreed
})

/** The comment or reply the agreement started, while it's still the viewer's unsent draft. */
const draft = computed(() => {
  const { decision, prKey } = props.finding
  const started = decision?.kind === 'agreed' ? decision.handoff : null
  if (handoff.value !== 'draft') return null

  if (started?.kind === 'comment') {
    const lines = sideLines(started.place)
    const place = pathWithLines(started.path, lines && { start: lines.start, end: lines.start })
    return {
      label: 'Your draft comment',
      where: `on ${place} · not sent yet`,
      action: 'Edit in Files',
      // The draft's file on Remote, scrolled to it.
      open: () => void attempt(() => reveal(prKey, started.path, started.draftKey)),
    }
  }

  const view = thread.value?.view
  if (started?.kind !== 'reply' || !view) return null
  return {
    label: 'Your draft reply',
    where: `in ${thread.value.name} · not sent yet`,
    action: 'Open in Conversation',
    open: () => openThread(view),
  }
})

const dismissal = computed(() => (props.finding.decision?.kind === 'dismissed' ? props.finding.decision : null))
const REASONS = DISMISS_REASONS.map(reason => ({
  reason,
  label: REASON_LABELS[reason],
  icon: DISMISS_REASON_BADGES[reason].icon,
}))

const note = ref('')
watch(
  () => [props.finding.key, dismissal.value?.note] as const,
  ([, stored]) => {
    note.value = stored ?? ''
  },
  { immediate: true },
)

/** The same reason again takes it back. */
function pickReason(reason: DismissReason) {
  const chosen = dismissal.value?.reason === reason ? null : reason
  void attempt(() => setReason(props.finding, chosen, note.value.trim()))
}

function saveNote() {
  const text = note.value.trim()
  if (!dismissal.value || text === dismissal.value.note) return
  void attempt(() => setReason(props.finding, dismissal.value?.reason ?? null, text))
}

function run(action: (finding: Finding) => Promise<unknown>) {
  void attempt(() => action(props.finding))
}
</script>

<template>
  <div v-if="section === 'to-check'" class="mt-3 flex flex-wrap items-center gap-2">
    <template v-if="ownPr">
      <UButton
        v-if="canContinue"
        label="Continue in terminal"
        icon="i-lucide-terminal"
        size="sm"
        variant="soft"
        color="neutral"
        @click="run(continueInTerminal)"
      />
      <AppTooltip text="Copy for agent" shortcut="copyForAgent">
        <UButton
          label="Copy for agent"
          icon="i-lucide-copy"
          size="sm"
          variant="soft"
          color="neutral"
          @click="run(copyForAgent)"
        />
      </AppTooltip>
    </template>
    <AppTooltip v-else :text="commentLabel" shortcut="reply">
      <UButton :label="commentLabel" :icon="commentIcon" size="sm" @click="run(toggleComment)" />
    </AppTooltip>
    <AppTooltip text="Agree" shortcut="agree">
      <UButton label="Agree" icon="i-lucide-check" size="sm" variant="soft" color="neutral" @click="run(toggleAgree)" />
    </AppTooltip>
    <AppTooltip text="Dismiss" shortcut="markDone">
      <UButton
        label="Dismiss"
        icon="i-lucide-x"
        size="sm"
        variant="soft"
        color="neutral"
        class="ms-auto"
        @click="run(toggleDismiss)"
      />
    </AppTooltip>
  </div>

  <div v-else-if="line" class="mt-3 space-y-2.5 text-sm">
    <div class="flex items-center gap-2">
      <UIcon :name="lineBadge.icon" class="size-4 shrink-0" :class="lineBadge.text" />
      <span class="flex-1 min-w-0 text-toned">{{ line }}</span>
      <UButton
        label="Undo"
        icon="i-lucide-undo-2"
        size="sm"
        variant="ghost"
        color="neutral"
        class="shrink-0"
        @click="run(undo)"
      />
    </div>

    <div v-if="draft" class="flex items-center gap-2">
      <UIcon :name="DRAFT_BADGES.held.icon" class="size-4 shrink-0" :class="DRAFT_BADGES.held.text" />
      <span class="flex-1 min-w-0 truncate">
        <span class="font-medium" :class="DRAFT_BADGES.held.text">{{ draft.label }}</span>
        <span class="ms-1 text-muted">{{ draft.where }}</span>
      </span>
      <UButton
        :label="draft.action"
        icon="i-lucide-arrow-right"
        size="sm"
        variant="ghost"
        color="neutral"
        class="shrink-0"
        @click="draft.open"
      />
    </div>

    <template v-if="dismissal">
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-muted">Why?</span>
        <UButton
          v-for="chip in REASONS"
          :key="chip.reason"
          :label="chip.label"
          :icon="chip.icon"
          size="xs"
          variant="outline"
          active-variant="solid"
          color="neutral"
          :active="dismissal.reason === chip.reason"
          :aria-pressed="dismissal.reason === chip.reason"
          @click="pickReason(chip.reason)"
        />
      </div>
      <UInput
        v-model="note"
        placeholder="A note for later reviews, optional"
        class="w-full"
        @blur="saveNote"
        @keydown.enter="saveNote"
      />
    </template>
  </div>
</template>
