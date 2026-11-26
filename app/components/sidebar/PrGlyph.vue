<script setup lang="ts">
import type { ProgressTone } from '@core/domain/prProgress'
import { REVIEW_BADGES } from '~/badges'

// Shape and color say whose move it is, so a column of them reads at a glance. The two
// the viewer can act on now are drawn filled, so they stand out from the rest.
const props = defineProps<{ tone: ProgressTone | null }>()

const ICONS: Record<Exclude<ProgressTone, 'action' | 'ready'>, { name: string; color: string }> = {
  waiting: { name: 'i-lucide-clock', color: 'text-muted' },
  blocked: { name: REVIEW_BADGES.changes_requested.icon, color: REVIEW_BADGES.changes_requested.text },
  done: { name: REVIEW_BADGES.approved.icon, color: REVIEW_BADGES.approved.text },
  draft: { name: 'i-lucide-git-pull-request-draft', color: 'text-dimmed' },
}
/** Before a PR's status is known. */
const UNKNOWN = { name: 'i-lucide-git-pull-request', color: 'text-muted' }

const icon = computed(() =>
  props.tone && props.tone !== 'action' && props.tone !== 'ready' ? ICONS[props.tone] : UNKNOWN,
)
</script>

<template>
  <span class="flex size-3.5 shrink-0 items-center justify-center" aria-hidden="true">
    <span
      v-if="tone === 'action'"
      class="flex size-3 items-center justify-center rounded-full border-[1.5px] border-current text-warning"
    >
      <span class="size-1.5 rounded-full bg-current" />
    </span>
    <span v-else-if="tone === 'ready'" class="flex size-3.5 items-center justify-center rounded-full bg-success">
      <UIcon name="i-lucide-check" class="size-2.5 text-inverted" />
    </span>
    <UIcon v-else :name="icon.name" class="size-3.5" :class="icon.color" />
  </span>
</template>
