<script setup lang="ts">
import type { ProgressTone } from '@core/domain/prProgress'
import type { Turn } from '@core/domain/stackTurn'
import type { StackView } from '@core/views/stacks'

// Which stack this is and how far along, then where it stands as one chip per turn,
// most relevant first, with how many PRs each covers. The chips use the strip's
// glyphs, so they double as its legend.
const props = defineProps<{ stack: StackView; currentPrKey?: string | null }>()
const emit = defineEmits<{ highlight: [turn: Turn | null]; open: [prKey: string] }>()
const { viewer, prLoad } = useWorkspace()

const TURN_GLYPHS: Record<Turn, ProgressTone> = { yours: 'action', merge: 'ready', waiting: 'waiting', draft: 'draft' }
const CHIP_CLASSES: Partial<Record<Turn, string>> = {
  yours: 'bg-warning/10 text-warning',
  merge: 'bg-success/10 text-success',
}

const authors = computed(() =>
  props.stack.authors
    .map(a => (a.login.toLowerCase() === viewer.value?.login.toLowerCase() ? 'You' : a.login))
    .join(', '),
)
const count = computed(() => `${props.stack.members.length} PRs`)

/** More chips may come while PRs whose status isn't known yet load. */
const loading = computed(() =>
  props.stack.members.some(m => !m.loaded && !m.progress && prLoad.value[m.pr.key] === 'loading'),
)
</script>

<template>
  <header class="space-y-2.5">
    <div class="flex items-center justify-between gap-6">
      <div class="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
        <h3 class="truncate text-base font-semibold text-highlighted">{{ stack.title }}</h3>
        <p class="text-xs text-muted">
          {{ count }} · {{ authors }} · into <code class="font-mono">{{ stack.baseRef }}</code>
        </p>
      </div>
      <StacksStrip :stack="stack" :current-pr-key="currentPrKey" @open="emit('open', $event)" />
    </div>
    <ul class="flex flex-wrap gap-1.5" @mouseleave="emit('highlight', null)">
      <li
        v-for="bucket in stack.buckets"
        :key="bucket.turn"
        class="flex items-center gap-1.5 rounded-md py-0.5 ps-1.5 pe-2 text-xs"
        :class="CHIP_CLASSES[bucket.turn] ?? 'bg-elevated text-default'"
        @mouseenter="emit('highlight', bucket.turn)"
      >
        <SidebarPrGlyph :tone="TURN_GLYPHS[bucket.turn]" class="scale-90" />
        <span class="font-semibold">{{ bucket.label }}</span>
        <span v-if="bucket.waitingFor" class="opacity-80">{{ bucket.waitingFor }}</span>
        <span class="ms-0.5 tabular-nums opacity-70" :aria-label="`${bucket.prKeys.length} PRs`">{{
          bucket.prKeys.length
        }}</span>
      </li>
      <li v-if="loading">
        <USkeleton class="h-[22px] w-28 rounded-md" />
      </li>
    </ul>
  </header>
</template>
