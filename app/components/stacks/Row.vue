<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { turnHeadline } from '@core/domain/stackTurn'
import type { StackView } from '@core/views/stacks'
import { PROGRESS_LABEL_CLASSES } from '~/progressStyles'

// A stack on a repo's Stacks page, as one row: what it is and its most relevant turn,
// then its strip and the facts, each in a column of its own so they line up.
const props = defineProps<{
  stack: StackView
  open: boolean
  /** When stacks of several repos are listed together. */
  showRepo?: boolean
}>()
defineEmits<{ toggle: [], open: [prKey: string] }>()
const { viewer } = useWorkspace()
const now = useNow()

const lead = computed(() => props.stack.buckets[0] ?? null)
const about = computed(() => [
  ...(props.showRepo ? [props.stack.repo] : []),
  `${props.stack.members.length} PRs`,
  ...props.stack.scopes,
].join(' · '))
const authors = computed(() => props.stack.authors
  .map(a => (a.login.toLowerCase() === viewer.value?.login.toLowerCase() ? 'You' : a.login))
  .join(', '))
const updated = computed(() => (props.stack.updatedAt ? shortAgo(props.stack.updatedAt, now.value) : ''))
</script>

<template>
  <div
    class="grid min-h-[52px] cursor-default grid-cols-[16px_16px_minmax(0,1fr)_220px_64px_56px_24px_36px] items-center gap-x-3 rounded-md px-2 py-1.5 text-[13px] hover:bg-elevated/50"
    @click="$emit('toggle')"
  >
    <button
      type="button"
      class="flex size-4 items-center justify-center rounded text-dimmed"
      :aria-expanded="open"
      :aria-label="`${open ? 'Collapse' : 'Expand'} ${stack.title}`"
      @click.stop="$emit('toggle')"
    >
      <UIcon name="i-lucide-chevron-right" class="size-3.5 transition-transform" :class="{ 'rotate-90': open }" />
    </button>
    <SidebarPrGlyph :tone="stack.tone" />

    <span class="min-w-0 space-y-0.5">
      <span class="flex min-w-0 items-baseline gap-2">
        <AppTooltip :text="stack.title">
          <span class="truncate font-medium text-highlighted">{{ stack.title }}</span>
        </AppTooltip>
        <span class="truncate text-xs text-muted">{{ about }}</span>
      </span>
      <span
        v-if="lead"
        class="block truncate"
        :class="stack.tone ? PROGRESS_LABEL_CLASSES[stack.tone] ?? 'text-muted' : 'text-muted'"
      >{{ turnHeadline(lead) }}</span>
      <USkeleton v-else class="h-3 w-40" />
    </span>

    <span class="overflow-hidden">
      <StacksStrip :stack="stack" @open="$emit('open', $event)" />
    </span>

    <AppTooltip :text="authors">
      <span class="flex -space-x-1">
        <DetailMessageAvatar v-for="author in stack.authors.slice(0, 3)" :key="author.login" :actor="author" small />
      </span>
    </AppTooltip>

    <span class="flex items-center gap-2.5 text-xs text-error tabular-nums">
      <AppTooltip v-if="stack.conflicts" :text="`${stack.conflicts} with conflicts`">
        <span class="inline-flex items-center">
          <UIcon name="i-lucide-git-merge-conflict" class="size-3" aria-hidden="true" />
          <span class="sr-only">{{ stack.conflicts }} with conflicts</span>
        </span>
      </AppTooltip>
      <AppTooltip v-if="stack.failing" :text="`${stack.failing} with failing checks`">
        <span class="inline-flex items-center gap-0.5">
          <UIcon name="i-lucide-circle-x" class="size-3" aria-hidden="true" />
          {{ stack.failing }}<span class="sr-only"> with failing checks</span>
        </span>
      </AppTooltip>
    </span>

    <span class="flex justify-center">
      <SidebarCountBadge v-if="stack.needsYou" :count="stack.needsYou" />
    </span>

    <span class="text-right text-xs text-muted tabular-nums">{{ updated }}</span>
  </div>
</template>
