<script setup lang="ts">
import { isStatusLoading } from '@core/views/sidebar'
import { stripLayout, type StackPr, type StackView, type StripMark } from '@core/views/stacks'

// A stack left to right, trunk first, one glyph per PR. Each mark is only as wide as
// it needs, a run's pill growing with its count, and the lines run between their edges.
const props = defineProps<{ stack: StackView; currentPrKey?: string | null }>()
const emit = defineEmits<{ open: [prKey: string] }>()
const { prLoad } = useWorkspace()

const SLOT = 14
const ROW = 16
const ROW_GAP = 4
/** How far a line stays clear of a mark, enough to clear the current PR's ring. */
const CLEAR = 2
/** Every line between two marks is this long, however wide they are, so none shrinks out of sight. */
const LINE = 4
const GAP = CLEAR + LINE + CLEAR
const TRUNK = 8
/** A run's pill: its border, padding and glyph, then a tabular digit at `text-xs`. */
const RUN_BASE = 22
const DIGIT = 7

interface Placed {
  mark: StripMark
  key: string
  left: number
  width: number
  row: number
}

const prsOf = (mark: StripMark): StackPr[] => (mark.kind === 'pr' ? [mark.pr] : mark.prs)
const widthOf = (mark: StripMark) => (mark.kind === 'pr' ? SLOT : RUN_BASE + String(mark.prs.length).length * DIGIT)

/** The trunk sits centered in the first slot. */
const trunkX = SLOT / 2
const FIRST_LEFT = trunkX + TRUNK / 2 + GAP

const layout = computed(() => {
  const { main, branches } = stripLayout(props.stack.members, props.currentPrKey ?? null)
  const mainRow = branches.length ? 2 : 1

  const place = (mark: StripMark, left: number, row: number): Placed => ({
    mark,
    key: prsOf(mark)[0]!.pr.key,
    left,
    width: widthOf(mark),
    row,
  })
  const after = (p: Placed) => p.left + p.width + GAP

  const placed: Placed[] = []
  const markOf = new Map<string, Placed>()
  let left = FIRST_LEFT
  for (const mark of main) {
    const item = place(mark, left, mainRow)
    placed.push(item)
    for (const pr of prsOf(mark)) markOf.set(pr.pr.key, item)
    left = after(item)
  }
  const mainMarks = [...placed]

  const sides: Placed[][] = []
  let branchEnd = 0
  for (const branch of branches) {
    const parent = markOf.get(branch.parentKey)
    let next = Math.max(parent ? after(parent) : FIRST_LEFT, branchEnd)
    const marks = branch.marks.map(mark => {
      const item = place(mark, next, 1)
      next = after(item)
      return item
    })
    branchEnd = next
    placed.push(...marks)
    if (parent) sides.push([parent, ...marks])
  }

  const width = Math.max(SLOT, ...placed.map(p => p.left + p.width))
  return { placed, mainMarks, sides, mainRow, width }
})

const centerX = (p: Placed) => p.left + p.width / 2
const top = (row: number) => (row - 1) * (ROW + ROW_GAP)
const y = (row: number) => top(row) + ROW / 2

const height = computed(() => layout.value.mainRow * ROW + (layout.value.mainRow - 1) * ROW_GAP)

/** Line segments between neighbouring marks, so no line runs under a glyph. */
const paths = computed(() => {
  const { mainMarks, sides, mainRow } = layout.value
  const segments: string[] = []
  let fromX = trunkX + TRUNK / 2 + CLEAR
  for (const mark of mainMarks) {
    segments.push(`M${fromX} ${y(mainRow)} H${mark.left - CLEAR}`)
    fromX = mark.left + mark.width + CLEAR
  }
  for (const [parent, ...marks] of sides) {
    const first = marks[0]!
    const x = centerX(parent!)
    // Up out of the parent, then along to the first mark of the branch.
    segments.push(`M${x} ${y(mainRow) - SLOT / 2 - CLEAR} C${x} ${y(1)} ${x} ${y(1)} ${first.left - CLEAR} ${y(1)}`)
    marks.slice(1).forEach((mark, i) => {
      segments.push(`M${marks[i]!.left + marks[i]!.width + CLEAR} ${y(1)} H${mark.left - CLEAR}`)
    })
  }
  return segments
})

const loading = (pr: StackPr) => isStatusLoading(pr, prLoad.value)

/** Marks the current PR. */
const CURRENT_RING = 'ring-[1.5px] ring-offset-1 ring-offset-(--ui-bg) ring-(--ui-text-highlighted)'

const markStyle = (item: Placed) => ({
  left: `${item.left}px`,
  top: `${top(item.row)}px`,
  width: `${item.width}px`,
  height: `${ROW}px`,
})
</script>

<template>
  <div class="relative shrink-0" :style="{ width: `${layout.width}px`, height: `${height}px` }">
    <svg
      class="absolute inset-0 overflow-visible text-(--ui-border-accented)"
      :width="layout.width"
      :height="height"
      aria-hidden="true"
    >
      <path v-for="(d, i) in paths" :key="i" :d="d" fill="none" stroke="currentColor" stroke-width="1.5" />
      <rect
        :x="trunkX - TRUNK / 2"
        :y="y(layout.mainRow) - TRUNK / 2"
        :width="TRUNK"
        :height="TRUNK"
        rx="2"
        class="fill-(--ui-text-dimmed)"
      />
    </svg>
    <StacksMarkPopover
      v-for="item in layout.placed"
      :key="item.key"
      :prs="prsOf(item.mark)"
      @open="emit('open', $event)"
    >
      <span class="absolute flex items-center justify-center" :style="markStyle(item)">
        <span
          v-if="item.mark.kind === 'run'"
          class="flex h-4 w-full items-center justify-center gap-0.5 rounded-full border border-accented text-xs text-muted tabular-nums"
        >
          <!-- Scaled, so the box is narrowed to match and the pill stays tight. -->
          <span class="flex w-2.5 justify-center">
            <SidebarPrGlyph :tone="item.mark.prs[0]!.progress?.tone ?? null" class="scale-75" />
          </span>
          {{ item.mark.prs.length }}
        </span>

        <USkeleton v-else-if="loading(item.mark.pr)" class="size-3 rounded-full" />

        <button
          v-else
          type="button"
          class="flex rounded-full"
          :class="{ [CURRENT_RING]: item.mark.pr.pr.key === currentPrKey }"
          :aria-label="item.mark.pr.title.description"
          @click.stop="emit('open', item.mark.pr.pr.key)"
        >
          <SidebarPrGlyph :tone="item.mark.pr.progress?.tone ?? null" />
        </button>
      </span>
    </StacksMarkPopover>
  </div>
</template>
