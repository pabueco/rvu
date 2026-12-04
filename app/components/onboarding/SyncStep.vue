<script setup lang="ts">
import type { ButtonProps } from '@nuxt/ui'
import { stageRows, syncPercent, type StageRowStage } from '@core/views/syncProgress'
import { STEP_BADGES } from '~/lib/badges'

const props = defineProps<{ repos: string[]; mode: 'setup' | 'add' }>()
defineEmits<{ keepWorking: [] }>()

const { syncStates, syncRepo } = useWorkspace()
const { checkouts } = usePreferences()

const STAGE_LABELS: Record<StageRowStage, string> = {
  listing: 'Listing open PRs',
  threads: 'Fetching PR threads',
  checks: 'Fetching CI checks and review status',
}

const progress = computed(() => props.repos.map(repo => syncStates.value[repo]?.progress ?? null))
const percent = computed(() => syncPercent(progress.value))

const stages = computed(() =>
  stageRows(progress.value).map(row => ({
    ...row,
    label: STAGE_LABELS[row.stage],
    badge: STEP_BADGES[row.status],
    labelClass: row.status === 'now' ? 'text-highlighted' : 'text-muted',
  })),
)

// The stage being worked on, or the last one once everything has moved past it.
const headline = computed(() => (stages.value.find(s => s.status === 'now') ?? stages.value.at(-1))?.label)

const failures = computed(() =>
  props.repos.flatMap(repo => {
    const error = syncStates.value[repo]?.error
    if (!error) return []
    const retry: ButtonProps = {
      label: 'Retry',
      color: 'error',
      variant: 'soft',
      onClick: () => void syncRepo(repo, { initial: true }),
    }
    return [{ repo, title: `Couldn’t sync ${repo}`, error, actions: [retry] }]
  }),
)

const synced = computed(() => props.repos.every(repo => syncStates.value[repo]?.progress?.stage === 'done'))
const missingCheckout = computed(() => props.repos.some(repo => !checkouts.value[repo]))

const hint = computed(() => {
  if (synced.value && missingCheckout.value) return 'Choose a local checkout for each repo to continue.'
  if (props.mode === 'setup') return 'You can use the app after the sync.'
  return undefined
})
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-5">
      <div class="space-y-2">
        <div class="flex items-baseline justify-between gap-3 text-sm">
          <span class="text-highlighted">{{ headline }}</span>
          <span class="text-muted tabular-nums">{{ percent }}%</span>
        </div>
        <UProgress :model-value="percent" />
      </div>

      <ul class="space-y-2 text-sm">
        <li v-for="stage in stages" :key="stage.stage" class="flex items-center gap-2.5">
          <UIcon :name="stage.badge.icon" class="size-4 shrink-0" :class="stage.badge.text" />
          <span class="flex-1" :class="stage.labelClass">{{ stage.label }}</span>
          <span v-if="stage.count" class="text-xs text-dimmed tabular-nums">{{ stage.count }}</span>
        </li>
      </ul>

      <UAlert
        v-for="failure in failures"
        :key="failure.repo"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="failure.title"
        :description="failure.error"
        :actions="failure.actions"
        orientation="horizontal"
      />

      <section class="space-y-2 border-t border-default pt-4">
        <div>
          <h3 class="font-semibold text-highlighted">Local checkouts</h3>
          <p class="text-sm text-muted">
            Select each repo’s local clone. rvu compares pushes in it, opens files in your editor and shows worktrees
            and Graphite branches. The PR’s branch doesn’t need to be checked out.
          </p>
        </div>
        <OnboardingCheckoutRows :repos="repos" />
      </section>
    </div>

    <OnboardingFooter :hint="hint">
      <UButton
        v-if="mode === 'add'"
        label="Sync in background"
        variant="soft"
        color="neutral"
        @click="$emit('keepWorking')"
      />
    </OnboardingFooter>
  </div>
</template>
