<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { isAuthor } from '@core/domain/roles'
import { threadsForAgent } from '@core/domain/threadForAgent'
import { plural } from '@core/domain/words'
import { GONE_NOTE } from '@core/views/changesSince'
import { summaryCard } from '@core/views/summaryCard'
import { SUMMARY_BADGES } from '~/lib/badges'

// On top of a PR's conversation: what waits on the viewer, and what changed since the starting point.
const { currentPr, currentGroups, mainThread, viewer, arrivedAt } = useWorkspace()
const { point, pointPushes, fellBack, recordLook } = useStartingPoint()

// Only navigating to the PR counts as looking. A sync while it's shown leaves `arrivedAt` alone,
// and `recordLook` clears it, so this runs once per arrival (spec §1). Before `usePrSummary`,
// so its first compare already starts from the shifted pair.
watch(
  () => Boolean(currentPr.value && arrivedAt.value?.prKey === currentPr.value.key),
  arrived => {
    if (arrived) recordLook()
  },
  { immediate: true },
)

const { changes, counted, seenPaths } = usePrSummary()
const { summaryFolded, setSummaryFolded } = usePreferences()
const copy = useCopy()
const now = useNow(60_000)

const own = computed(() => Boolean(currentPr.value && viewer.value && isAuthor(currentPr.value, viewer.value)))
const waiting = computed(() => currentGroups.value.find(group => group.key === 'needs_you')?.threads ?? [])

const card = computed(() => {
  const pr = currentPr.value
  if (!pr || !viewer.value) return null

  return summaryCard({
    pr,
    viewer: viewer.value.login,
    own: own.value,
    waiting: waiting.value,
    counted: counted.value,
    askedAgain: mainThread.value?.reviewRequest ?? null,
    note: fellBack.value ? GONE_NOTE : null,
    seenPaths: seenPaths.value,
    point: point.value,
    changes: changes.value,
  })
})

const whyAgo = computed(() => card.value?.why && shortAgo(card.value.why.at, now.value))
const hasTop = computed(() => Boolean(card.value?.why || card.value?.waiting))
const pushCount = computed(() => plural(pointPushes.value, 'push', 'pushes'))

// Nothing new and nothing waiting: the starting point and "Nothing new" say it all.
const showActions = computed(() => Boolean(card.value && (card.value.status?.kind !== 'nothing' || hasTop.value)))
const catchUpColor = computed(() => (card.value?.catchUp ? 'primary' : 'neutral'))
const catchUpVariant = computed(() => (card.value?.catchUp ? 'solid' : 'outline'))

const foldLabel = computed(() => (summaryFolded.value ? 'Unfold the summary' : 'Fold the summary'))
const foldIcon = computed(() => (summaryFolded.value ? 'i-lucide-chevron-down' : 'i-lucide-chevron-up'))

function copyForAgent() {
  if (card.value) void copy(threadsForAgent(card.value.forAgent), 'comments for an agent', { showText: false })
}
</script>

<template>
  <UCard v-if="card" :ui="{ body: 'p-2 sm:p-2 space-y-2' }">
    <!-- Catch up starts in step 3, so it shows its count but can't be pressed yet. -->
    <div v-if="summaryFolded" class="flex items-center gap-1">
      <SummaryStartingPointMenu class="min-w-0" />
      <UButton label="Catch up" :color="catchUpColor" :variant="catchUpVariant" class="ms-auto shrink-0" disabled>
        <template #trailing>
          <span class="text-xs tabular-nums">{{ card.catchUp }}</span>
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

      <div v-if="card.waiting" class="space-y-0.5 px-2.5 text-sm">
        <p class="font-medium text-highlighted">Waiting on you</p>
        <p class="flex items-center gap-1.5">
          <UIcon :name="SUMMARY_BADGES.waiting.icon" class="size-4 shrink-0" :class="SUMMARY_BADGES.waiting.text" />
          <span class="truncate text-default">{{ card.waiting }}</span>
        </p>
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

      <div class="space-y-1 px-2.5 text-sm">
        <p v-for="row in card.rows" :key="row.kind" class="flex items-center gap-1.5">
          <UIcon :name="SUMMARY_BADGES[row.kind].icon" class="size-4 shrink-0" :class="SUMMARY_BADGES[row.kind].text" />
          <span class="truncate text-default">{{ row.text }}</span>
        </p>
        <p v-if="card.status" class="text-muted">{{ card.status.text }}</p>
        <p v-if="card.note" class="text-muted">{{ card.note }}</p>
      </div>

      <div v-if="showActions" class="flex items-center gap-1.5">
        <UButton
          label="Catch up"
          :color="catchUpColor"
          :variant="catchUpVariant"
          class="flex-1 justify-center"
          disabled
        >
          <template #trailing>
            <span class="text-xs tabular-nums">{{ card.catchUp }}</span>
          </template>
        </UButton>
        <UButton
          v-if="own"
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
