<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { reviewLabel, reviewStatus, type ReviewStatus } from '@core/domain/prStatus'
import { REVIEWER_STATE_LABELS, reviewers, type Reviewer, type ReviewerState } from '@core/domain/reviewers'
import type { PullSnapshot } from '@core/domain/types'

const props = defineProps<{ snapshot: PullSnapshot, now: number }>()

const { countedBots } = useWorkspace()

const BADGES = {
  approved: { icon: 'i-lucide-check', color: 'success' },
  changes_requested: { icon: 'i-lucide-file-diff', color: 'caution' },
  review_required: { icon: 'i-lucide-eye', color: 'warning' },
  review_requested: { icon: 'i-lucide-eye', color: 'neutral' },
} as const satisfies Record<ReviewStatus, { icon: string, color: string }>
const ONLY_COMMENTS = { icon: 'i-lucide-message-square', color: 'neutral' } as const

const ROW_ICONS: Record<ReviewerState, { name: string, class: string }> = {
  changes_requested: { name: 'i-lucide-file-diff', class: 'text-caution' },
  requested: { name: 'i-lucide-circle-dashed', class: 'text-dimmed' },
  approved: { name: 'i-lucide-check', class: 'text-success' },
  commented: { name: 'i-lucide-message-square', class: 'text-muted' },
  dismissed: { name: 'i-lucide-circle-slash', class: 'text-dimmed' },
}

const list = computed(() => reviewers(props.snapshot, countedBots.value))
const status = computed(() => reviewStatus(props.snapshot, countedBots.value))
const label = computed(() => reviewLabel(status.value, list.value.people))
const badge = computed(() => status.value ? BADGES[status.value] : ONLY_COMMENTS)

const name = (r: Reviewer) => r.kind === 'team' ? r.name : `@${r.name}`

function detail(r: Reviewer) {
  const by = r.requestedBy ? ` by @${r.requestedBy}` : ''
  const ago = r.at ? ` · ${shortAgo(r.at, props.now)}` : ''
  return `${REVIEWER_STATE_LABELS[r.state]}${r.state === 'requested' ? by : ''}${ago}`
}
</script>

<template>
  <UPopover v-if="label" mode="hover" :open-delay="150" :close-delay="150" :content="{ align: 'start' }">
    <UBadge size="md" variant="subtle" v-bind="badge" :label="label" />
    <template #content>
      <div class="w-72 max-w-full p-1 text-sm">
        <p v-if="!list.people.length" class="px-2 py-1 text-muted">
          No reviewers yet.
        </p>
        <ul v-else>
          <li v-for="r in list.people" :key="r.name" class="flex items-center gap-1.5 px-2 py-1">
            <UIcon :name="ROW_ICONS[r.state].name" class="size-4 shrink-0" :class="ROW_ICONS[r.state].class" />
            <span class="min-w-0 flex-1 truncate select-text" :title="name(r)">{{ name(r) }}</span>
            <span class="shrink-0 text-xs text-muted" :title="r.at ? new Date(r.at).toLocaleString() : undefined">{{ detail(r) }}</span>
          </li>
        </ul>
        <template v-if="list.bots.length">
          <p class="mt-1 border-t border-default px-2 pt-2 pb-1 text-xs font-medium text-muted">
            Bots · not counted
          </p>
          <ul class="opacity-70">
            <li v-for="r in list.bots" :key="r.name" class="flex items-center gap-1.5 px-2 py-1">
              <UIcon :name="ROW_ICONS[r.state].name" class="size-4 shrink-0" :class="ROW_ICONS[r.state].class" />
              <span class="min-w-0 flex-1 truncate select-text">@{{ r.name }}</span>
              <span class="shrink-0 text-xs text-muted">{{ detail(r) }}</span>
            </li>
          </ul>
          <p class="px-2 pt-1 pb-1.5 text-xs text-dimmed">
            To count one, add it under “Bots to treat as people” in Settings.
          </p>
        </template>
      </div>
    </template>
  </UPopover>
</template>
