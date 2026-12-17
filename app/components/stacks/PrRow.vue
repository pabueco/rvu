<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { unresolvedThreads } from '@core/domain/prStatus'
import { shownDescription } from '@core/domain/prTitle'
import { isLongWait, prWaitingSince } from '@core/views/overview'
import { prSteps, rowStatus } from '@core/views/prSteps'
import { isStatusLoading } from '@core/views/sidebar'
import { byAuthors, type SharedFacts, type StackPr } from '@core/views/stacks'
import { progressLabelClass } from '~/lib/progressStyles'
import { LANE, ROW_COLUMNS, ROW_GLYPH, WIDE_ONLY } from '~/lib/rowColumns'

// A PR as one row on the Overview and a stack page's PRs tab, on a stack row's columns, whether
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
  /** What every PR in its stack has, said once above the list, so the row leaves it out. */
  shared?: SharedFacts
}>()
/** `range` when Shift was held, to select every row from the last one clicked. */
const emit = defineEmits<{ open: []; toggle: [range: boolean] }>()
const { viewer, prLoad } = useWorkspace()
const { of } = useWorktrees()
const { unread } = useActionRuns()
const now = useNow()

const indent = computed(() => `${props.item.branchDepth * LANE}px`)
const pending = computed(() => prLoad.value[props.item.pr.key] === 'loading')
/** Placeholders while a PR whose status isn't known yet loads. */
const unknown = computed(() => isStatusLoading(props.item, prLoad.value))

/** What the PR is about and who wrote it, after its number: "#12 · feat · app · by anna". */
const facts = computed(() => {
  const { title, pr } = props.item
  const by = byAuthors(pr.author ? [pr.author] : [], viewer.value)
  const type = title.type === props.shared?.type ? null : title.type
  return [type, title.scope, by].filter((fact): fact is string => !!fact)
})

/** The labels its stack doesn't already say every PR has. */
const labels = computed(() => {
  const shared = new Set(props.shared?.labels.map(label => label.id))
  return props.item.pr.labels.filter(label => !shared.has(label.id))
})
/** All of them on hover, as they give up their room first. */
const labelNames = computed(() => labels.value.map(label => label.name).join(', '))

/** Known here too, so the tag gets a separator only when it shows. */
const checkedOut = computed(() => Boolean(of(props.item.pr)))

const titleClass = computed(() => (props.item.pr.isDraft ? 'text-muted' : 'text-highlighted'))
const hasUnreadRun = computed(() => unread.value.prs.has(props.item.pr.key))
const description = computed(() => shownDescription(props.item.title))
const status = computed(() => rowStatus(props.item))
const statusLabel = computed(() => status.value?.label ?? '—')
const statusClass = computed(() => (status.value ? progressLabelClass(status.value.tone) : 'text-dimmed'))

const steps = computed(() => (unknown.value ? null : prSteps(props.item)))
const unresolved = computed(() => unresolvedThreads(props.item.threads))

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

const root = ref<HTMLElement>()
useScrollIntoView(root, () => props.current)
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
      <USkeleton v-if="unknown" class="size-3.5 rounded-full" :class="ROW_GLYPH" />
      <PrGlyph v-else :tone="status?.tone ?? null" :approved="item.progress?.approved" :class="ROW_GLYPH" />
    </span>

    <span class="min-w-0" :style="{ paddingLeft: indent }">
      <span class="flex items-center gap-1.5">
        <button
          type="button"
          class="min-w-0 truncate text-left font-medium"
          :class="titleClass"
          :aria-current="current ? 'page' : undefined"
          @click.stop="click"
        >
          <span>{{ description }}</span>
        </button>
        <UnreadDot v-if="hasUnreadRun" />
      </span>
      <!-- Its facts are short and keep their room, so the labels and the folder give theirs up first. -->
      <span class="mt-0.5 flex min-w-0 items-center gap-1 overflow-hidden text-xs text-muted">
        <template v-if="showRepo">
          <span class="shrink-0">{{ item.pr.repo }}</span>
          <span class="shrink-0">·</span>
        </template>
        <span class="shrink-0 tabular-nums">#{{ item.pr.number }}</span>
        <template v-for="(fact, i) in facts" :key="i">
          <span class="shrink-0">·</span>
          <span class="shrink-0">{{ fact }}</span>
        </template>
        <template v-if="labels.length">
          <span class="shrink-0">·</span>
          <AppTooltip :text="labelNames">
            <span class="flex min-w-0 shrink-[100] items-center gap-1 overflow-hidden">
              <UIcon name="i-lucide-tag" class="size-3 shrink-0" aria-hidden="true" />
              <!-- Wider apart than a dot and its name, so each dot reads as its own label's. -->
              <span class="flex items-center gap-2">
                <span v-for="label in labels" :key="label.id" class="inline-flex shrink-0 items-center gap-1">
                  <LabelDot :color="label.color" class="size-1.5" />
                  {{ label.name }}
                </span>
              </span>
            </span>
          </AppTooltip>
        </template>
        <template v-if="checkedOut">
          <span class="shrink-0">·</span>
          <WorktreeTag :pr="item.pr" />
        </template>
      </span>
    </span>

    <span class="min-w-0">
      <USkeleton v-if="unknown" class="h-3 w-32" />
      <span v-else class="block truncate" :class="statusClass">{{ statusLabel }}</span>
    </span>

    <StepBars :steps="steps" :draft="item.pr.isDraft" />

    <span class="flex">
      <ThreadCounts :needs-you="item.needsYou" :unresolved="unresolved" />
    </span>

    <span class="justify-end" :class="WIDE_ONLY">
      <USkeleton v-if="pending && !item.pr.stats" class="h-3 w-14" />
      <PrStats v-else :stats="item.pr.stats" hide-files />
    </span>

    <span class="text-right tabular-nums" :class="timeClass">{{ ago }}</span>
  </div>
</template>
