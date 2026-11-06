<script setup lang="ts">
import type { ProgressTone } from '@core/domain/prProgress'
import { checksBreakdown, checksLabel } from '@core/domain/prStatus'
import { REVIEWER_STATE_LABELS } from '@core/domain/reviewers'
import type { SidebarPr } from '@core/views/sidebar'

const props = defineProps<{ item: SidebarPr }>()

// The color says whose move it is, as thread states do.
const TONES: Record<ProgressTone, { icon: string, color: string }> = {
  action: { icon: 'i-lucide-circle-dot', color: 'text-warning' },
  waiting: { icon: 'i-lucide-hourglass', color: 'text-dimmed' },
  blocked: { icon: 'i-lucide-file-diff', color: 'text-caution' },
  done: { icon: 'i-lucide-check', color: 'text-success' },
  draft: { icon: 'i-lucide-circle-dashed', color: 'text-dimmed' },
}

const progressTitle = computed(() => {
  const people = props.item.progress?.people ?? []
  return people.length
    ? people.map(r => `${r.kind === 'team' ? r.name : `@${r.name}`}: ${REVIEWER_STATE_LABELS[r.state]}`).join('\n')
    : undefined
})

// Running and passing checks stay quiet, so a failure stands out.
const failing = computed(() => {
  const checks = props.item.pr.signals?.checks
  return checks?.state === 'failure' ? checks : null
})
</script>

<template>
  <span
    v-if="item.progress"
    class="inline-flex items-center gap-0.5 whitespace-nowrap"
    :class="TONES[item.progress.tone].color"
    :title="progressTitle"
  >
    <UIcon :name="TONES[item.progress.tone].icon" class="size-3 shrink-0" />
    {{ item.progress.label }}
  </span>
  <span
    v-if="failing"
    class="inline-flex items-center gap-0.5 whitespace-nowrap text-error"
    :title="checksBreakdown(failing)"
  >
    <UIcon name="i-lucide-circle-x" class="size-3 shrink-0" />
    {{ checksLabel(failing) }}
  </span>
  <span
    v-if="item.conflicts"
    class="inline-flex items-center gap-0.5 whitespace-nowrap text-error"
    title="Has conflicts with the base branch"
  >
    <UIcon name="i-lucide-git-merge" class="size-3 shrink-0" />
    Conflicts
  </span>
  <span
    v-if="item.threads"
    class="inline-flex items-center gap-0.5 whitespace-nowrap tabular-nums"
    :title="`${item.threads.resolved} of ${item.threads.total} threads resolved`"
  >
    <UIcon name="i-lucide-message-square-check" class="size-3 shrink-0" />
    {{ item.threads.resolved }}/{{ item.threads.total }}
  </span>
</template>
