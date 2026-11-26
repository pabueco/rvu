<script setup lang="ts">
import type { BadgeProps } from '@nuxt/ui'
import type { ProgressTone } from '@core/domain/prProgress'
import type { Turn } from '@core/domain/stackTurn'
import { isStatusLoading } from '@core/views/sidebar'
import { authorNames, type StackView } from '@core/views/stacks'

// Which stack this is and how far along, then where it stands as one chip per turn,
// most relevant first, with how many PRs each covers. The chips use the strip's
// glyphs, so they double as its legend.
const props = defineProps<{ stack: StackView; currentPrKey?: string | null }>()
const emit = defineEmits<{ highlight: [turn: Turn | null]; open: [prKey: string] }>()
const { viewer, prLoad } = useWorkspace()

const TURN_GLYPHS: Record<Turn, ProgressTone> = { yours: 'action', merge: 'ready', waiting: 'waiting', draft: 'draft' }
const TURN_COLORS: Record<Turn, BadgeProps['color']> = {
  yours: 'warning',
  merge: 'success',
  waiting: 'neutral',
  draft: 'neutral',
}

const authors = computed(() => authorNames(props.stack, viewer.value))
const count = computed(() => `${props.stack.members.length} PRs`)

/** More chips may come while PRs whose status isn't known yet load. */
const loading = computed(() => props.stack.members.some(member => isStatusLoading(member, prLoad.value)))
</script>

<template>
  <header class="space-y-2.5">
    <div class="flex items-center justify-between gap-6">
      <div class="flex min-w-0 flex-wrap items-baseline gap-x-5">
        <h3 class="truncate text-lg font-semibold text-highlighted">{{ stack.title }}</h3>
        <p class="text-sm text-muted">
          {{ count }} · {{ authors }} · into <code class="font-mono">{{ stack.baseRef }}</code>
        </p>
      </div>
      <StacksStrip :stack="stack" :current-pr-key="currentPrKey" @open="emit('open', $event)" />
    </div>
    <ul class="flex flex-wrap gap-1.5" @mouseleave="emit('highlight', null)">
      <li v-for="bucket in stack.buckets" :key="bucket.turn" @mouseenter="emit('highlight', bucket.turn)">
        <UBadge variant="soft" :color="TURN_COLORS[bucket.turn]" class="gap-1.5" size="lg">
          <template #leading>
            <SidebarPrGlyph :tone="TURN_GLYPHS[bucket.turn]" class="scale-90" />
          </template>
          <span class="font-semibold">{{ bucket.label }}</span>
          <span v-if="bucket.waitingFor" class="opacity-80">{{ bucket.waitingFor }}</span>
          <span class="ms-0.5 tabular-nums opacity-70" :aria-label="`${bucket.prKeys.length} PRs`">
            {{ bucket.prKeys.length }}
          </span>
        </UBadge>
      </li>
      <li v-if="loading">
        <USkeleton class="h-[22px] w-28 rounded-md" />
      </li>
    </ul>
  </header>
</template>
