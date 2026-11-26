<script setup lang="ts">
import { checksBreakdown } from '@core/domain/prStatus'
import type { SidebarPr } from '@core/views/sidebar'

// Only what still needs doing: running and passing checks stay quiet, and so do
// resolved threads, so a failure stands out. Failures go last, so their red lines up
// along the edge.
const props = defineProps<{
  item: SidebarPr
  /**
   * Failing checks list what failed on hover, as in PR view's header. Not in the
   * sidebar, whose rows are buttons, and where it would pop up while scanning.
   */
  checksPopover?: boolean
}>()

const failing = computed(() => {
  const checks = props.item.pr.signals?.checks
  return checks?.state === 'failure' ? checks : null
})
const threads = computed(() => {
  const progress = props.item.threads
  const open = progress ? progress.total - progress.resolved : 0
  return open && progress ? { open, total: progress.total } : null
})
</script>

<template>
  <span v-if="threads || item.conflicts || failing" class="flex shrink-0 items-center gap-2.5 tabular-nums">
    <AppTooltip v-if="threads" :text="`${threads.open} of ${threads.total} threads unresolved`">
      <span class="inline-flex items-center gap-0.5 text-muted">
        <UIcon name="i-lucide-message-square" class="size-3" aria-hidden="true" />
        {{ threads.open }}<span class="sr-only"> unresolved</span>
      </span>
    </AppTooltip>

    <AppTooltip v-if="item.conflicts" text="Has conflicts with the base branch">
      <span class="inline-flex text-error">
        <UIcon name="i-lucide-git-merge-conflict" class="size-3" aria-hidden="true" />
        <span class="sr-only">Conflicts</span>
      </span>
    </AppTooltip>

    <template v-if="failing">
      <DetailChecksPopover v-if="checksPopover" :checks="failing" :pr-url="item.pr.url">
        <span class="inline-flex items-center gap-0.5 text-error">
          <UIcon name="i-lucide-circle-x" class="size-3" aria-hidden="true" />
          {{ failing.failed }}<span class="sr-only"> failing</span>
        </span>
      </DetailChecksPopover>
      <AppTooltip v-else :text="checksBreakdown(failing)">
        <span class="inline-flex items-center gap-0.5 text-error">
          <UIcon name="i-lucide-circle-x" class="size-3" aria-hidden="true" />
          {{ failing.failed }}<span class="sr-only"> failing</span>
        </span>
      </AppTooltip>
    </template>
  </span>
</template>
