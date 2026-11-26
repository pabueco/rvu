<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { sameLogin } from '@core/domain/threadState'
import { describeReviewers, verdictGroups, type Reviewer, type Verdict } from '@core/domain/reviewers'
import { isLongWait, prWaitingSince } from '@core/views/overview'
import type { StackPr } from '@core/views/stacks'
import { PROGRESS_LABEL_CLASSES } from '~/progressStyles'
import { LANE, ROW_COLUMNS, WIDE_ONLY } from '~/rowColumns'

// A PR as one row on the Overview and the Stack tab, on a stack row's columns, whether
// it's in a stack or on its own. A side branch's glyph and title move right a lane per
// level, so a stack's rail can draw it.
const props = defineProps<{
  item: StackPr
  /** When PRs of several repos are listed together. */
  showRepo?: boolean
  /** The PR on screen. */
  current?: boolean
  /** Out of focus, as while a turn chip covering other PRs is hovered. */
  dimmed?: boolean
  /** Whether its time says when it last changed, or how long it has waited where it stands. */
  time?: 'updated' | 'waiting'
  /** Picking PRs to change together: a click selects it rather than opening it. */
  selecting?: boolean
  selected?: boolean
}>()
/** `range` when Shift was held, to select every row from the last one clicked. */
const emit = defineEmits<{ open: []; toggle: [range: boolean] }>()
const { viewer, prLoad } = useWorkspace()
const copy = useCopy()
const now = useNow()

const indent = computed(() => `${props.item.branchDepth * LANE}px`)
const pending = computed(() => prLoad.value[props.item.pr.key] === 'loading')
/** Placeholders while a PR whose status isn't known yet loads. */
const unknown = computed(() => pending.value && !props.item.loaded && !props.item.progress)

/** What the PR is about, after its number: "#12 · feat · app". */
const kind = computed(() => [props.item.title.type, props.item.title.scope].filter(Boolean).join(' · '))

const byViewer = computed(() => !!viewer.value && sameLogin(props.item.pr.author?.login, viewer.value.login))

/** People get their picture, teams the team icon. */
const reviewerActor = (r: Reviewer) => ({
  login: r.name,
  kind: r.kind === 'bot' ? ('bot' as const) : ('user' as const),
})

// Each verdict is said once, in the status glyphs' shapes, followed by whoever gave it,
// so faces can overlap without hiding what anyone said.
const VERDICT_GLYPHS: Record<Verdict, { icon: string; color: string }> = {
  changes_requested: { icon: 'i-lucide-file-diff', color: 'text-caution' },
  approved: { icon: 'i-lucide-circle-check', color: 'text-success' },
  commented: { icon: 'i-lucide-message-square', color: 'text-muted' },
  pending: { icon: 'i-lucide-clock', color: 'text-muted' },
}
/** Faces per verdict before the rest become a count. */
const FACES = 3
const reviewerGroups = computed(() =>
  verdictGroups(props.item.progress?.people ?? []).map(group => ({
    verdict: group.verdict,
    glyph: VERDICT_GLYPHS[group.verdict],
    faces: group.people.slice(0, FACES),
    hiddenCount: Math.max(0, group.people.length - FACES),
  })),
)

const titleClass = computed(() => [
  props.item.pr.isDraft ? 'text-muted' : 'text-highlighted',
  { 'first-letter:uppercase': props.item.title.type },
])
const statusLabel = computed(() => props.item.progress?.label ?? '—')
const statusClass = computed(() => {
  const progress = props.item.progress
  if (!progress) return 'text-dimmed'

  return PROGRESS_LABEL_CLASSES[progress.tone] ?? 'text-muted'
})
const authorName = computed(() => (byViewer.value ? 'You' : (props.item.pr.author?.login ?? 'ghost')))
const authorClass = computed(() => (byViewer.value ? 'font-medium text-highlighted' : 'text-default'))

const since = computed(() => (props.time === 'waiting' ? prWaitingSince(props.item) : props.item.pr.updatedAt))
/** A draft waits on nobody but its author. */
const longWait = computed(
  () => props.time === 'waiting' && props.item.turn !== 'draft' && isLongWait(since.value, now.value),
)

const ago = computed(() => shortAgo(since.value, now.value))
const timeClass = computed(() => (longWait.value ? 'text-caution' : 'text-muted'))

const click = (event: MouseEvent) => (props.selecting ? emit('toggle', event.shiftKey) : emit('open'))
const background = computed(() => {
  if (props.selecting && props.selected) return props.current ? 'bg-primary/20' : 'bg-primary/10 hover:bg-primary/15'
  return props.current ? 'list-item-selected' : 'hover:bg-elevated/50'
})

// The keys move which row is current, and it shouldn't move out of sight.
const root = ref<HTMLElement>()
watch(
  () => props.current,
  current => {
    if (current) root.value?.scrollIntoView({ block: 'nearest' })
  },
)
</script>

<template>
  <div
    ref="root"
    :class="[
      ROW_COLUMNS,
      'h-13 cursor-default rounded-md text-sm transition-opacity',
      background,
      // So a shift+click selects rows, not the text between them.
      { 'select-none': selecting },
      { 'opacity-30': dimmed },
    ]"
    @click="click"
  >
    <!-- The checkbox's click toggles here, where Shift can be read, rather than through its own update. -->
    <span class="flex" @click.stop="click">
      <UCheckbox v-if="selecting" :model-value="selected" :aria-label="`Select ${item.pr.title}`" />
    </span>
    <span class="relative z-20 flex" :style="{ marginLeft: indent }">
      <USkeleton v-if="unknown" class="size-3.5 rounded-full" />
      <SidebarPrGlyph v-else :tone="item.progress?.tone ?? null" />
    </span>

    <span class="min-w-0" :style="{ paddingLeft: indent }">
      <AppTooltip :text="item.pr.title">
        <button
          type="button"
          class="block w-full truncate text-left font-medium"
          :class="titleClass"
          :aria-current="current ? 'page' : undefined"
          @click.stop="click"
        >
          {{ item.title.description }}
        </button>
      </AppTooltip>
      <span class="flex min-w-0 items-center gap-1 text-xs text-muted">
        <span v-if="showRepo" class="shrink-0">{{ item.pr.repo }} ·</span>
        <AppTooltip text="Copy link to PR">
          <button type="button" class="tabular-nums hover:text-default" @click.stop="copy(item.pr.url, 'link to PR')">
            #{{ item.pr.number }}
          </button>
        </AppTooltip>
        <span v-if="kind" class="truncate">· {{ kind }}</span>
        <WorktreeTag :pr="item.pr" />
      </span>
    </span>

    <span class="min-w-0">
      <USkeleton v-if="unknown" class="h-3 w-32" />
      <span v-else class="block truncate" :class="statusClass">{{ statusLabel }}</span>
    </span>

    <span class="min-w-0 items-center overflow-hidden" :class="WIDE_ONLY">
      <USkeleton v-if="pending && !item.loaded" class="h-3 w-12" />
      <AppTooltip v-else-if="item.progress?.people.length" :text="describeReviewers(item.progress.people)">
        <span class="flex items-center gap-2.5">
          <span v-for="group in reviewerGroups" :key="group.verdict" class="flex shrink-0 items-center gap-1">
            <UIcon :name="group.glyph.icon" class="size-3.5 shrink-0" :class="group.glyph.color" />
            <span class="flex -space-x-1">
              <template v-for="r in group.faces" :key="r.name">
                <UIcon v-if="r.kind === 'team'" name="i-lucide-users" class="size-[18px] text-muted" />
                <DetailMessageAvatar v-else :actor="reviewerActor(r)" size="small" />
              </template>
            </span>
            <span v-if="group.hiddenCount" class="text-sm text-muted tabular-nums">+{{ group.hiddenCount }}</span>
          </span>
        </span>
      </AppTooltip>
    </span>

    <span class="flex items-center text-sm">
      <USkeleton v-if="pending && !item.pr.signals" class="h-3 w-10" />
      <SidebarPrSignals v-else :item="item" checks-popover />
    </span>

    <span class="flex min-w-0 items-center gap-1.5">
      <DetailMessageAvatar :actor="item.pr.author" size="small" />
      <span class="truncate" :class="authorClass">{{ authorName }}</span>
    </span>

    <span class="justify-end text-sm" :class="WIDE_ONLY">
      <USkeleton v-if="pending && !item.pr.stats" class="h-3 w-14" />
      <PrStats v-else :stats="item.pr.stats" hide-files />
    </span>

    <span class="flex justify-center">
      <SidebarCountBadge v-if="item.needsYou" :count="item.needsYou" />
    </span>

    <span class="text-right text-sm tabular-nums" :class="timeClass">{{ ago }}</span>
  </div>
</template>
