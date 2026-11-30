<script setup lang="ts">
import type { ProgressTone } from '@core/domain/prProgress'
import { REVIEW_BADGES, type Badge } from '~/lib/badges'

// Shape and color say whose move it is, so a column of them reads at a glance. The two
// the viewer can act on now are drawn filled, so they stand out from the rest. An approved
// PR with something in the way keeps the approved icon, in the color of the viewer's move.
const props = defineProps<{ tone: ProgressTone | null; approved?: boolean }>()

const ICONS: Record<Exclude<ProgressTone, 'action' | 'ready'>, Pick<Badge, 'icon' | 'text'>> = {
  waiting: { icon: 'i-lucide-clock', text: 'text-muted' },
  blocked: REVIEW_BADGES.changes_requested,
  done: REVIEW_BADGES.approved,
  draft: { icon: 'i-lucide-git-pull-request-draft', text: 'text-dimmed' },
}
const APPROVED_ACTION: Pick<Badge, 'icon' | 'text'> = { icon: REVIEW_BADGES.approved.icon, text: 'text-warning' }
/** Before a PR's status is known. */
const UNKNOWN: Pick<Badge, 'icon' | 'text'> = { icon: 'i-lucide-git-pull-request', text: 'text-muted' }

const showsDot = computed(() => props.tone === 'action' && !props.approved)

const glyph = computed(() => {
  if (props.tone === 'action' && props.approved) return APPROVED_ACTION
  return props.tone && props.tone !== 'action' && props.tone !== 'ready' ? ICONS[props.tone] : UNKNOWN
})
</script>

<template>
  <span class="flex size-3.5 shrink-0 items-center justify-center" aria-hidden="true">
    <span
      v-if="showsDot"
      class="flex size-3 items-center justify-center rounded-full border-[1.5px] border-current text-warning"
    >
      <span class="size-1.5 rounded-full bg-current" />
    </span>
    <span v-else-if="tone === 'ready'" class="flex size-3.5 items-center justify-center rounded-full bg-success">
      <UIcon name="i-lucide-check" class="size-2.5 text-inverted" />
    </span>
    <UIcon v-else :name="glyph.icon" class="size-3.5" :class="glyph.text" />
  </span>
</template>
