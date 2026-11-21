<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { turnHeadline } from '@core/domain/stackTurn'
import { isLongWait, stackWaitingSince } from '@core/views/dashboard'
import type { StackView } from '@core/views/stacks'
import { PROGRESS_LABEL_CLASSES, STACK_ICON_CLASSES } from '~/progressStyles'
import { ROW_COLUMNS, WIDE_ONLY } from '~/rowColumns'

// A stack on the Dashboard, on the PR rows' columns: what it is, its most relevant turn
// as its status, its strip where a PR has its reviewers, then its PRs' facts added up.
const props = defineProps<{
  stack: StackView
  open: boolean
  /** When stacks of several repos are listed together. */
  showRepo?: boolean
  /** Whether its time says when it last changed, or how long it has waited where it stands. */
  time?: 'updated' | 'waiting'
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
const since = computed(() => (props.time === 'waiting' ? stackWaitingSince(props.stack) : props.stack.updatedAt))
const ago = computed(() => (since.value ? shortAgo(since.value, now.value) : ''))
/** A draft waits on nobody but its author. */
const longWait = computed(() => props.time === 'waiting' && lead.value?.turn !== 'draft' && Boolean(since.value) && isLongWait(since.value, now.value))
</script>

<template>
  <!-- Open, it heads its PRs: tinted, and square, as its frame rounds the corners. -->
  <div
    :class="[ROW_COLUMNS, 'h-13 cursor-default text-[13px]', open ? 'bg-elevated/50 hover:bg-elevated/70' : 'rounded-md hover:bg-elevated/50']"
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
    <UIcon name="i-lucide-layers" class="size-3.5" :class="stack.tone ? STACK_ICON_CLASSES[stack.tone] : 'text-muted'" />

    <span class="min-w-0">
      <AppTooltip :text="stack.title">
        <span class="block truncate font-medium leading-[18px] text-highlighted">{{ stack.title }}</span>
      </AppTooltip>
      <span class="block truncate text-xs text-muted">{{ about }}</span>
    </span>

    <span class="min-w-0">
      <span
        v-if="lead"
        class="block truncate"
        :class="stack.tone ? PROGRESS_LABEL_CLASSES[stack.tone] ?? 'text-muted' : 'text-muted'"
      >{{ turnHeadline(lead) }}</span>
      <USkeleton v-else class="h-3 w-32" />
    </span>

    <span class="overflow-hidden" :class="WIDE_ONLY">
      <StacksStrip :stack="stack" @open="$emit('open', $event)" />
    </span>

    <span class="flex items-center gap-2.5 text-xs tabular-nums">
      <AppTooltip v-if="stack.openThreads" :text="`${stack.openThreads} threads unresolved`">
        <span class="inline-flex items-center gap-0.5 text-muted">
          <UIcon name="i-lucide-message-square" class="size-3" aria-hidden="true" />
          {{ stack.openThreads }}<span class="sr-only"> unresolved</span>
        </span>
      </AppTooltip>
      <AppTooltip v-if="stack.conflicts" :text="`${stack.conflicts} with conflicts`">
        <span class="inline-flex items-center text-error">
          <UIcon name="i-lucide-git-merge-conflict" class="size-3" aria-hidden="true" />
          <span class="sr-only">{{ stack.conflicts }} with conflicts</span>
        </span>
      </AppTooltip>
      <AppTooltip v-if="stack.failing" :text="`${stack.failing} with failing checks`">
        <span class="inline-flex items-center gap-0.5 text-error">
          <UIcon name="i-lucide-circle-x" class="size-3" aria-hidden="true" />
          {{ stack.failing }}<span class="sr-only"> with failing checks</span>
        </span>
      </AppTooltip>
    </span>

    <!-- One author is named, as on a PR's row. Several are only faces, named on hover. -->
    <AppTooltip :text="authors">
      <span class="flex min-w-0 items-center gap-1.5">
        <span class="flex shrink-0 -space-x-1">
          <DetailMessageAvatar v-for="author in stack.authors.slice(0, 4)" :key="author.login" :actor="author" small />
        </span>
        <span v-if="stack.authors.length === 1" class="truncate">{{ authors }}</span>
      </span>
    </AppTooltip>

    <span class="justify-end text-xs" :class="WIDE_ONLY">
      <PrStats :stats="stack.stats" hide-files />
    </span>

    <span class="flex justify-center">
      <SidebarCountBadge v-if="stack.needsYou" :count="stack.needsYou" />
    </span>

    <span class="text-right text-xs tabular-nums" :class="longWait ? 'text-caution' : 'text-muted'">{{ ago }}</span>
  </div>
</template>
