<script setup lang="ts">
import { agoText } from '@core/domain/preview'
import { plural } from '@core/domain/words'
import { ADDRESSED_BADGE, AGENT_ICON } from '~/lib/badges'

/**
 * What a document's bar offers, beside the list and in full view: what changed, its comments, how it reads, and the
 * copy for an agent.
 */
const props = defineProps<{
  documentId: string
  /** How many passages changed since the last round, or null when the text is as it was sent. */
  changes: number | null
  full: boolean
}>()

const { contentOf, lastRoundOf, changesShown } = useDocuments()
const { documentMarksHidden, setDocumentMarksHidden } = usePreferences()
const now = useNow(60_000)
const { commentsOf, unsentCount, copyForAgent } = useDocumentComments()

const openCount = computed(
  () => commentsOf(props.documentId).filter(comment => comment.status.kind !== 'resolved').length,
)

const changedRound = computed(() => (props.changes === null ? null : lastRoundOf(props.documentId)))

/** "Round 1 sent 25m ago" */
const roundSent = computed(() => {
  const round = changedRound.value
  return round ? `Round ${round.round} sent ${agoText(round.copiedAt, now.value)}` : ''
})

const changesOn = computed(() => changesShown.value && !documentMarksHidden.value)

/** While the comments are hidden, the changes are too, so turning them on shows both. */
function toggleChanges() {
  changesShown.value = !changesOn.value
  if (changesShown.value) void setDocumentMarksHidden(false)
}

/** Why there's nothing to copy, or null when there is. */
const blocked = computed(() => {
  if (unsentCount(props.documentId) === 0) return 'No unsent comments to copy'
  return contentOf(props.documentId).state === 'ready' ? null : 'The document isn’t there to quote from'
})
</script>

<template>
  <template v-if="changedRound">
    <span v-if="full" class="shrink-0 text-sm text-muted">{{ roundSent }}</span>
    <!-- Beside the list the bar has no room for it. -->
    <AppTooltip :text="full ? undefined : roundSent">
      <UButton
        :icon="ADDRESSED_BADGE.icon"
        :label="`Since round ${changedRound.round}`"
        variant="ghost"
        color="neutral"
        active-variant="soft"
        :active="changesOn"
        :aria-pressed="changesOn"
        class="shrink-0"
        :ui="{ leadingIcon: ADDRESSED_BADGE.text }"
        @click="toggleChanges"
      >
        <template v-if="changes" #trailing>
          <span class="font-normal text-muted tabular-nums">{{ changes }}</span>
        </template>
      </UButton>
    </AppTooltip>
  </template>
  <span v-if="openCount > 0" class="shrink-0 text-sm text-muted">{{ plural(openCount, 'comment') }}</span>
  <DocumentsReadingPopover />
  <AppTooltip
    :text="blocked ?? 'Copy the unsent comments for an agent'"
    :shortcut="blocked ? undefined : 'copyForAgent'"
  >
    <!-- The tooltip goes on this, because a disabled button gets no pointer events. -->
    <span class="shrink-0">
      <UButton
        :icon="AGENT_ICON"
        label="Copy for agent"
        :disabled="blocked !== null"
        @click="copyForAgent(documentId)"
      />
    </span>
  </AppTooltip>
</template>
