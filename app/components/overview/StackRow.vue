<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { turnHeadline } from '@core/domain/stackTurn'
import { isLongWait, stackWaitingSince } from '@core/views/overview'
import { plural } from '@core/domain/words'
import { byAuthors, type StackView } from '@core/views/stacks'
import { progressLabelClass, stackIconClass } from '~/lib/progressStyles'
import { ROW_COLUMNS, ROW_GLYPH, WIDE_ONLY } from '~/lib/rowColumns'

// A stack on the Overview, on the PR rows' columns: what it is, its most relevant turn
// as its status, then its PRs' bars, threads and size added up.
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
defineEmits<{ toggle: [] }>()
const { viewer, openStack } = useWorkspace()
const { unread } = useActionRuns()
const now = useNow()

const lead = computed(() => props.stack.buckets[0] ?? null)
/** What it is, what it's about and who wrote it: "acme/api · 3 PRs · api · by lee-wong". */
const about = computed(() => {
  const { repo, members, scopes, authors } = props.stack
  const by = byAuthors(authors, viewer.value)
  return [props.showRepo ? repo : null, plural(members.length, 'PR'), ...scopes, by].filter(
    (part): part is string => !!part,
  )
})
/** Open, its PRs' own rows show theirs. */
const hidesUnreadRun = computed(
  () => !props.open && props.stack.members.some(member => unread.value.prs.has(member.pr.key)),
)
const statusClass = computed(() => progressLabelClass(props.stack.tone))
const iconClass = computed(() => stackIconClass(props.stack.tone))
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

const background = computed(() => (props.current ? 'list-item-selected' : 'hover:bg-elevated/50'))

const root = ref<HTMLElement>()
useScrollIntoView(root, () => props.current)
</script>

<template>
  <div ref="root" :class="[ROW_COLUMNS, 'h-13 cursor-default rounded-md text-sm', background]" @click="$emit('toggle')">
    <button
      type="button"
      class="flex size-4 items-center justify-center rounded text-dimmed"
      :aria-expanded="open"
      :aria-label="`${open ? 'Collapse' : 'Expand'} ${stack.title}`"
      @click.stop="$emit('toggle')"
    >
      <UIcon name="i-lucide-chevron-right" class="size-4 transition-transform" :class="{ 'rotate-90': open }" />
    </button>

    <UIcon name="i-lucide-layers" class="size-3.5" :class="[iconClass, ROW_GLYPH]" />

    <span class="min-w-0">
      <span class="flex items-center gap-1.5">
        <button
          type="button"
          class="min-w-0 cursor-pointer truncate text-left font-medium text-highlighted hover:underline"
          @click.stop="openStack(stack.key)"
        >
          <span>{{ stack.title }}</span>
        </button>
        <UnreadDot v-if="hidesUnreadRun" />
      </span>
      <span class="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-muted">
        <template v-for="(part, i) in about" :key="i">
          <span v-if="i" class="shrink-0">·</span>
          <span class="truncate">{{ part }}</span>
        </template>
      </span>
    </span>

    <span class="min-w-0">
      <span v-if="lead" class="block truncate" :class="statusClass">{{ turnHeadline(lead) }}</span>
      <USkeleton v-else class="h-3 w-32" />
    </span>

    <StepBars :steps="stack.steps" />

    <span class="flex">
      <ThreadCounts :needs-you="stack.needsYou" :unresolved="stack.openThreads" />
    </span>

    <span class="justify-end" :class="WIDE_ONLY">
      <PrStats :stats="stack.stats" hide-files />
    </span>

    <span class="text-right tabular-nums" :class="timeClass">{{ ago }}</span>
  </div>
</template>
