<script setup lang="ts">
import type { BadgeProps } from '@nuxt/ui'
import { shortAgo } from '@core/domain/preview'
import type { ProgressTone } from '@core/domain/prProgress'
import type { Turn } from '@core/domain/stackTurn'
import { isStatusLoading } from '@core/views/sidebar'
import { authorNames, type StackView } from '@core/views/stacks'

// What the stack is and how far along: its facts, its name, then where it stands as one
// chip per turn, most relevant first, with how many PRs each covers. The chips use the
// strip's glyphs, so they double as its legend.
const props = defineProps<{ stack: StackView; currentPrKey?: string | null }>()
const emit = defineEmits<{ highlight: [turn: Turn | null]; open: [prKey: string] }>()
const { viewer, prLoad } = useWorkspace()
const { stackStats } = useFiles()

const now = useNow(60_000)

const TURN_GLYPHS: Record<Turn, ProgressTone> = { yours: 'action', merge: 'ready', waiting: 'waiting', draft: 'draft' }
const TURN_COLORS: Record<Turn, BadgeProps['color']> = {
  yours: 'warning',
  merge: 'success',
  waiting: 'neutral',
  draft: 'neutral',
}

const authors = computed(() => authorNames(props.stack, viewer.value))
const count = computed(() => `${props.stack.members.length} PRs`)

/** Worded as the PR header words it. */
const updatedAgo = computed(() => {
  const ago = shortAgo(props.stack.updatedAt, now.value)
  return ago === 'now' ? 'updated just now' : `updated ${ago} ago`
})
const updatedAt = computed(() => new Date(props.stack.updatedAt).toLocaleString())

/** More chips may come while PRs whose status isn't known yet load. */
const loading = computed(() => props.stack.members.some(member => isStatusLoading(member, prLoad.value)))
</script>

<template>
  <div>
    <p class="flex h-4 min-w-0 gap-1.5 overflow-hidden text-xs leading-4 whitespace-nowrap text-muted">
      <span>{{ count }}</span>
      <span class="text-dimmed">·</span>
      <span class="truncate">{{ authors }}</span>
      <span class="text-dimmed">·</span>
      <span class="flex gap-1">
        <span>into</span>
        <code class="font-mono">{{ stack.baseRef }}</code>
      </span>
      <template v-if="stackStats">
        <span class="text-dimmed">·</span>
        <PrStats :stats="stackStats" />
      </template>
      <span class="text-dimmed">·</span>
      <span :title="updatedAt">{{ updatedAgo }}</span>
    </p>

    <h1 class="mt-1 truncate text-2xl font-semibold leading-snug text-highlighted">{{ stack.title }}</h1>

    <div class="mt-3 flex items-center gap-4">
      <ul class="flex flex-wrap gap-1.5" @mouseleave="emit('highlight', null)">
        <li v-for="bucket in stack.buckets" :key="bucket.turn" @mouseenter="emit('highlight', bucket.turn)">
          <UBadge variant="soft" :color="TURN_COLORS[bucket.turn]" class="gap-1.5" size="lg">
            <template #leading>
              <PrGlyph :tone="TURN_GLYPHS[bucket.turn]" class="scale-90" />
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
      <StacksStrip :stack="stack" :current-pr-key="currentPrKey" class="ms-auto" @open="emit('open', $event)" />
    </div>
  </div>
</template>
