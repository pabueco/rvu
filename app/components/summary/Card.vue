<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { threadsForAgent } from '@core/domain/threadForAgent'
import { plural } from '@core/domain/words'
import { GONE_NOTE } from '@core/views/changesSince'
import { summaryCard, type SummaryCard } from '@core/views/summaryCard'
import { SUMMARY_BADGES } from '~/lib/badges'

// On top of a PR's conversation: what waits on the viewer, and what changed since the starting point.
const { currentPr, currentGroups, mainThread, viewer, ownsCurrentPr, currentCountedThreads } = useWorkspace()
const { point, pointPushes, fellBack } = useStartingPoint()
const { changes } = usePrSummary()
const { unchecked, start } = useCatchUp()
const { summaryFolded, setSummaryFolded } = usePreferences()
const copy = useCopy()
const now = useNow(60_000)

const waiting = computed(() => currentGroups.value.find(group => group.key === 'needs_you')?.threads ?? [])

const card = computed(() => {
  const pr = currentPr.value
  if (!pr || !viewer.value) return null

  return summaryCard({
    pr,
    viewer: viewer.value.login,
    own: ownsCurrentPr.value,
    waiting: waiting.value,
    counted: currentCountedThreads.value,
    askedAgain: mainThread.value?.reviewRequest ?? null,
    note: fellBack.value ? GONE_NOTE : null,
    point: point.value,
    changes: changes.value,
  })
})

const whyAgo = computed(() => card.value?.why && shortAgo(card.value.why.at, now.value))
const hasTop = computed(() => Boolean(card.value?.why || card.value?.waiting))
const pushCount = computed(() => plural(pointPushes.value, 'push', 'pushes'))

const catchUpColor = computed(() => (unchecked.value ? 'primary' : 'neutral'))
const catchUpVariant = computed(() => (unchecked.value ? 'solid' : 'outline'))

/** A row starts Catch up at its part. The size row, on All changes, starts at the beginning. */
function startAt(row: SummaryCard['rows'][number]) {
  start(row.kind === 'size' ? undefined : row.kind)
}

// The rows are aligned to the start, so the chevron is pushed to the end.
const ROW_CHEVRON = 'ms-auto text-dimmed'

const foldLabel = computed(() => (summaryFolded.value ? 'Unfold the summary' : 'Fold the summary'))
const foldIcon = computed(() => (summaryFolded.value ? 'i-lucide-chevron-down' : 'i-lucide-chevron-up'))

function copyForAgent() {
  if (card.value) void copy(threadsForAgent(card.value.forAgent), 'comments for an agent', { showText: false })
}
</script>

<template>
  <UCard v-if="card" :ui="{ body: 'p-2 sm:p-2 space-y-2' }">
    <div v-if="summaryFolded" class="flex items-center gap-1">
      <SummaryStartingPointMenu class="min-w-0" />
      <UButton
        label="Catch up"
        :color="catchUpColor"
        :variant="catchUpVariant"
        class="ms-auto shrink-0"
        @click="start()"
      >
        <template #trailing>
          <span class="text-xs tabular-nums">{{ unchecked }}</span>
        </template>
      </UButton>
      <AppTooltip :text="foldLabel">
        <UButton
          :icon="foldIcon"
          :aria-label="foldLabel"
          variant="ghost"
          color="neutral"
          @click="setSummaryFolded(false)"
        />
      </AppTooltip>
    </div>

    <template v-else>
      <p v-if="card.why" class="flex items-baseline gap-1 px-2.5 text-sm">
        <span class="truncate text-default">{{ card.why.text }}</span>
        <span class="text-dimmed">·</span>
        <span class="shrink-0 text-dimmed">{{ whyAgo }}</span>
      </p>

      <div v-if="card.waiting">
        <p class="px-2.5 text-sm font-medium text-highlighted">Waiting on you</p>
        <UButton
          :label="card.waiting"
          :icon="SUMMARY_BADGES.waiting.icon"
          trailing-icon="i-lucide-chevron-right"
          variant="ghost"
          color="neutral"
          block
          class="justify-start font-normal"
          :ui="{ leadingIcon: SUMMARY_BADGES.waiting.text, trailingIcon: ROW_CHEVRON }"
          @click="start('waiting')"
        />
      </div>

      <USeparator v-if="hasTop" />

      <div class="flex items-center gap-1">
        <SummaryStartingPointMenu class="min-w-0" />
        <span class="ms-auto shrink-0 text-xs text-dimmed">{{ pushCount }}</span>
        <AppTooltip :text="foldLabel">
          <UButton
            :icon="foldIcon"
            :aria-label="foldLabel"
            variant="ghost"
            color="neutral"
            @click="setSummaryFolded(true)"
          />
        </AppTooltip>
      </div>

      <div>
        <UButton
          v-for="row in card.rows"
          :key="row.kind"
          :label="row.text"
          :icon="SUMMARY_BADGES[row.kind].icon"
          trailing-icon="i-lucide-chevron-right"
          variant="ghost"
          color="neutral"
          block
          class="justify-start font-normal"
          :ui="{ leadingIcon: SUMMARY_BADGES[row.kind].text, trailingIcon: ROW_CHEVRON }"
          @click="startAt(row)"
        />
        <p v-if="card.status" class="px-2.5 text-sm text-muted">{{ card.status.text }}</p>
        <p v-if="card.note" class="px-2.5 text-sm text-muted">{{ card.note }}</p>
      </div>

      <div v-if="card.actions" class="flex items-center gap-1.5">
        <UButton
          label="Catch up"
          :color="catchUpColor"
          :variant="catchUpVariant"
          class="flex-1 justify-center"
          @click="start()"
        >
          <template #trailing>
            <span class="text-xs tabular-nums">{{ unchecked }}</span>
          </template>
        </UButton>
        <UButton
          v-if="ownsCurrentPr"
          label="Copy for agent"
          icon="i-lucide-bot"
          variant="outline"
          color="neutral"
          :disabled="!card.forAgent.length"
          @click="copyForAgent"
        />
      </div>

      <p v-if="card.restacked" class="flex items-center gap-1.5 px-2.5 text-sm" :class="SUMMARY_BADGES.restacked.text">
        <UIcon :name="SUMMARY_BADGES.restacked.icon" class="size-4 shrink-0" />
        <span>{{ card.restacked }}</span>
      </p>
    </template>
  </UCard>
</template>
