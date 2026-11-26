<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { turnHeadline } from '@core/domain/stackTurn'
import { isLongWait, stackWaitingSince } from '@core/views/overview'
import { authorNames, type StackView } from '@core/views/stacks'
import { PROGRESS_LABEL_CLASSES, STACK_ICON_CLASSES } from '~/progressStyles'
import { ROW_COLUMNS, WIDE_ONLY } from '~/rowColumns'

// A stack on the Overview, on the PR rows' columns: what it is, its most relevant turn
// as its status, its strip where a PR has its reviewers, then its PRs' facts added up.
const props = defineProps<{
  stack: StackView
  open: boolean
  /** The Overview's highlighted row. */
  current?: boolean
  /** When stacks of several repos are listed together. */
  showRepo?: boolean
  /** Whether its time says when it last changed, or how long it has waited where it stands. */
  time?: 'updated' | 'waiting'
}>()
defineEmits<{ toggle: []; open: [prKey: string] }>()
const { viewer } = useWorkspace()
const now = useNow()

const lead = computed(() => props.stack.buckets[0] ?? null)
const about = computed(() => {
  const parts = [`${props.stack.members.length} PRs`, ...props.stack.scopes]
  if (props.showRepo) parts.unshift(props.stack.repo)

  return parts.join(' · ')
})
const statusClass = computed(
  () => (props.stack.tone ? PROGRESS_LABEL_CLASSES[props.stack.tone] : undefined) ?? 'text-muted',
)
const iconClass = computed(() => (props.stack.tone ? STACK_ICON_CLASSES[props.stack.tone] : 'text-muted'))
const authors = computed(() => authorNames(props.stack, viewer.value))
const since = computed(() => (props.time === 'waiting' ? stackWaitingSince(props.stack) : props.stack.updatedAt))
const ago = computed(() => (since.value ? shortAgo(since.value, now.value) : ''))
/** A draft waits on nobody but its author. */
const longWait = computed(
  () =>
    props.time === 'waiting' &&
    lead.value?.turn !== 'draft' &&
    Boolean(since.value) &&
    isLongWait(since.value, now.value),
)
const timeClass = computed(() => (longWait.value ? 'text-caution' : 'text-muted'))

const background = computed(() => {
  if (props.current) return 'list-item-selected'
  return props.open ? 'bg-elevated/50 hover:bg-elevated/70' : 'hover:bg-elevated/50'
})

const root = ref<HTMLElement>()
watch(
  () => props.current,
  current => {
    if (current) root.value?.scrollIntoView({ block: 'nearest' })
  },
)
</script>

<template>
  <!-- Open, it heads its PRs: tinted, and square, as its frame rounds the corners. -->
  <div
    ref="root"
    :class="[ROW_COLUMNS, 'h-13 cursor-default text-sm', background, { 'rounded-md': !open }]"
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

    <UIcon name="i-lucide-layers" class="size-3.5" :class="iconClass" />

    <span class="min-w-0">
      <AppTooltip :text="stack.title">
        <span class="block truncate font-medium text-highlighted">{{ stack.title }}</span>
      </AppTooltip>
      <span class="block truncate text-xs text-muted">{{ about }}</span>
    </span>

    <span class="min-w-0">
      <span v-if="lead" class="block truncate" :class="statusClass">{{ turnHeadline(lead) }}</span>
      <USkeleton v-else class="h-3 w-32" />
    </span>

    <span class="overflow-hidden" :class="WIDE_ONLY">
      <StacksStrip :stack="stack" @open="$emit('open', $event)" />
    </span>

    <StackSignals :signals="stack" />

    <!-- One author is named, as on a PR's row. Several are only faces, named on hover. -->
    <AppTooltip :text="authors">
      <span class="flex min-w-0 items-center gap-1.5">
        <span class="flex shrink-0 -space-x-1">
          <DetailMessageAvatar
            v-for="author in stack.authors.slice(0, 4)"
            :key="author.login"
            :actor="author"
            size="small"
          />
        </span>
        <span v-if="stack.authors.length === 1" class="truncate">{{ authors }}</span>
      </span>
    </AppTooltip>

    <span class="justify-end text-sm" :class="WIDE_ONLY">
      <PrStats :stats="stack.stats" hide-files />
    </span>

    <span class="flex justify-center">
      <SidebarCountBadge v-if="stack.needsYou" :count="stack.needsYou" />
    </span>

    <span class="text-right text-sm tabular-nums" :class="timeClass">{{ ago }}</span>
  </div>
</template>
