<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import { shownDescription } from '@core/domain/prTitle'
import { sameLogin } from '@core/domain/threadState'
import { isLongWait, prWaitingSince } from '@core/views/overview'
import { isStatusLoading } from '@core/views/sidebar'
import type { StackPr } from '@core/views/stacks'
import { progressLabelClass } from '~/lib/progressStyles'
import { LANE, ROW_COLUMNS, WIDE_ONLY } from '~/lib/rowColumns'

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
const { of } = useWorktrees()
const now = useNow()

const indent = computed(() => `${props.item.branchDepth * LANE}px`)
const pending = computed(() => prLoad.value[props.item.pr.key] === 'loading')
/** Placeholders while a PR whose status isn't known yet loads. */
const unknown = computed(() => isStatusLoading(props.item, prLoad.value))

/** What the PR is about, after its number: "#12 · feat · app". */
const kind = computed(() => [props.item.title.type, props.item.title.scope].filter(Boolean).join(' · '))

/** All of them on hover, as they give up their room first. */
const labelNames = computed(() => props.item.pr.labels.map(label => label.name).join(', '))

/** Known here too, so the tag gets a separator only when it shows. */
const checkedOut = computed(() => Boolean(of(props.item.pr)))

const byViewer = computed(() => !!viewer.value && sameLogin(props.item.pr.author?.login, viewer.value.login))

const titleClass = computed(() => (props.item.pr.isDraft ? 'text-muted' : 'text-highlighted'))
const description = computed(() => shownDescription(props.item.title))
const statusLabel = computed(() => props.item.progress?.label ?? '—')
const statusClass = computed(() => {
  const progress = props.item.progress
  if (!progress) return 'text-dimmed'

  return progressLabelClass(progress.tone)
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
      <USkeleton v-if="unknown" class="size-3.5 rounded-full" />
      <PrGlyph v-else :tone="item.progress?.tone ?? null" :approved="item.progress?.approved" />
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
          {{ description }}
        </button>
      </AppTooltip>
      <span class="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-muted">
        <template v-if="showRepo">
          <span class="shrink-0">{{ item.pr.repo }}</span>
          <span class="shrink-0">·</span>
        </template>
        <span class="shrink-0 tabular-nums">#{{ item.pr.number }}</span>
        <template v-if="kind">
          <span class="shrink-0">·</span>
          <span class="truncate">{{ kind }}</span>
        </template>
        <template v-if="item.pr.labels.length">
          <span class="shrink-0">·</span>
          <AppTooltip :text="labelNames">
            <span class="flex min-w-0 shrink-[100] items-center gap-1 overflow-hidden">
              <UIcon name="i-lucide-tag" class="size-3 shrink-0" aria-hidden="true" />
              <!-- Wider apart than a dot and its name, so each dot reads as its own label's. -->
              <span class="flex items-center gap-2">
                <span v-for="label in item.pr.labels" :key="label.id" class="inline-flex shrink-0 items-center gap-1">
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

    <span class="min-w-0 items-center overflow-hidden" :class="WIDE_ONLY">
      <USkeleton v-if="pending && !item.loaded" class="h-3 w-12" />
      <StacksReviewerFaces v-else-if="item.progress?.people.length" :people="item.progress.people" />
    </span>

    <span class="flex items-center">
      <USkeleton v-if="pending && !item.pr.signals" class="h-3 w-10" />
      <PrSignals v-else :item="item" checks-popover />
    </span>

    <span class="flex min-w-0 items-center gap-1.5">
      <DetailMessageAvatar :actor="item.pr.author" size="row" />
      <span class="truncate" :class="authorClass">{{ authorName }}</span>
    </span>

    <span class="justify-end" :class="WIDE_ONLY">
      <USkeleton v-if="pending && !item.pr.stats" class="h-3 w-14" />
      <PrStats v-else :stats="item.pr.stats" hide-files />
    </span>

    <span class="flex justify-center">
      <CountBadge v-if="item.needsYou" :count="item.needsYou" />
    </span>

    <span class="text-right tabular-nums" :class="timeClass">{{ ago }}</span>
  </div>
</template>
