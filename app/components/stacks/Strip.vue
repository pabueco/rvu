<script setup lang="ts">
import { stripLayout, type StackPr, type StackView, type StripMark } from '@core/views/stacks'

// A stack left to right, trunk first, one glyph per PR. Marks sit on a grid of equal
// columns, so the lines between them follow from column numbers alone.
const props = defineProps<{ stack: StackView, currentPrKey?: string | null }>()
const { viewer, prLoad } = useWorkspace()

const SLOT = 14
const GAP = 4
const ROW = 16
const ROW_GAP = 4
/** How far a line stays clear of a mark's center. */
const CLEAR = SLOT / 2 + 1.5

interface Placed {
  mark: StripMark
  key: string
  col: number
  /** Columns it takes: one for a PR, more for a run's count. */
  span: number
  row: number
}

const prsOf = (mark: StripMark): StackPr[] => (mark.kind === 'pr' ? [mark.pr] : mark.prs)
const spanOf = (mark: StripMark) => (mark.kind === 'pr' ? 1 : String(mark.prs.length).length + 1)

const layout = computed(() => {
  const { main, branches } = stripLayout(props.stack.members, props.currentPrKey ?? null)
  const mainRow = branches.length ? 2 : 1
  const placed: Placed[] = []
  const colOf = new Map<string, Placed>()
  let col = 2 // The trunk takes the first.
  for (const mark of main) {
    const item = { mark, key: prsOf(mark)[0]!.pr.key, col, span: spanOf(mark), row: mainRow }
    placed.push(item)
    for (const pr of prsOf(mark)) colOf.set(pr.pr.key, item)
    col += item.span
  }
  const mainMarks = [...placed]
  const sides: Placed[][] = []
  let branchEnd = 0
  for (const branch of branches) {
    const parent = colOf.get(branch.parentKey)
    let next = Math.max(parent ? parent.col + parent.span : 2, branchEnd)
    const marks = branch.marks.map((mark) => {
      const item = { mark, key: prsOf(mark)[0]!.pr.key, col: next, span: spanOf(mark), row: 1 }
      next += item.span
      return item
    })
    branchEnd = next
    placed.push(...marks)
    if (parent) sides.push([parent, ...marks])
  }
  const columns = Math.max(...placed.map(p => p.col + p.span - 1), 1)
  return { placed, mainMarks, sides, mainRow, columns, rows: mainRow }
})

const x = (p: Pick<Placed, 'col' | 'span'>) => (p.col - 1) * (SLOT + GAP) + (p.span * SLOT + (p.span - 1) * GAP) / 2
const y = (row: number) => (row - 1) * (ROW + ROW_GAP) + ROW / 2
const halfWidth = (p: Placed) => (p.span * SLOT + (p.span - 1) * GAP) / 2 + 1.5

const width = computed(() => layout.value.columns * SLOT + (layout.value.columns - 1) * GAP)
const height = computed(() => layout.value.rows * ROW + (layout.value.rows - 1) * ROW_GAP)

/** Line segments between neighbouring marks, so no line runs under a glyph. */
const paths = computed(() => {
  const { mainMarks, sides, mainRow } = layout.value
  const trunk = { col: 1, span: 1 }
  const segments: string[] = []
  let fromX = x(trunk) + 4
  for (const mark of mainMarks) {
    segments.push(`M${fromX} ${y(mainRow)} H${x(mark) - halfWidth(mark)}`)
    fromX = x(mark) + halfWidth(mark)
  }
  for (const [parent, ...marks] of sides) {
    const first = marks[0]!
    // Up out of the parent, then along to the first mark of the branch.
    segments.push(`M${x(parent!)} ${y(mainRow) - CLEAR} C${x(parent!)} ${y(1)} ${x(parent!)} ${y(1)} ${x(first) - halfWidth(first)} ${y(1)}`)
    marks.slice(1).forEach((mark, i) => {
      segments.push(`M${x(marks[i]!) + halfWidth(marks[i]!)} ${y(1)} H${x(mark) - halfWidth(mark)}`)
    })
  }
  return segments
})

const isViewer = (login: string | undefined) => login?.toLowerCase() === viewer.value?.login.toLowerCase()
const authorOf = (pr: StackPr) => (isViewer(pr.pr.author?.login) ? 'You' : pr.pr.author?.login ?? 'ghost')
const statusOf = (pr: StackPr) => pr.progress?.label ?? (pr.loaded ? 'No status' : 'Loading…')

function tooltip(mark: StripMark): string {
  if (mark.kind === 'pr') return `#${mark.pr.pr.number} ${mark.pr.pr.title}\n${authorOf(mark.pr)} · ${statusOf(mark.pr)}`
  const shown = mark.prs.slice(0, 5).map(p => `#${p.pr.number} ${p.pr.title}`)
  const more = mark.prs.length > 5 ? [`+${mark.prs.length - 5} more`] : []
  return [`${mark.prs.length} PRs · ${statusOf(mark.prs[0]!)}`, ...shown, ...more].join('\n')
}

const loading = (pr: StackPr) => !pr.loaded && !pr.progress && prLoad.value[pr.pr.key] === 'loading'
</script>

<template>
  <div class="relative shrink-0" :style="{ width: `${width}px`, height: `${height}px` }">
    <svg class="absolute inset-0 overflow-visible text-(--ui-border-accented)" :width="width" :height="height" aria-hidden="true">
      <path v-for="(d, i) in paths" :key="i" :d="d" fill="none" stroke="currentColor" stroke-width="1.5" />
      <rect :x="x({ col: 1, span: 1 }) - 4" :y="y(layout.mainRow) - 4" width="8" height="8" rx="2" class="fill-(--ui-text-dimmed)" />
    </svg>
    <div
      class="relative grid"
      :style="{ gridTemplateColumns: `repeat(${layout.columns}, ${SLOT}px)`, gridAutoRows: `${ROW}px`, gap: `${ROW_GAP}px ${GAP}px` }"
    >
      <AppTooltip v-for="item in layout.placed" :key="item.key" :text="tooltip(item.mark)">
        <span
          class="flex items-center justify-center"
          :style="{ gridColumn: `${item.col} / span ${item.span}`, gridRow: item.row }"
        >
          <span
            v-if="item.mark.kind === 'run'"
            class="flex h-4 w-full items-center justify-center gap-0.5 rounded-full border border-accented text-[10px] text-muted tabular-nums"
          >
            <SidebarPrGlyph :tone="item.mark.prs[0]!.progress?.tone ?? null" class="scale-75" />{{ item.mark.prs.length }}
          </span>
          <USkeleton v-else-if="loading(item.mark.pr)" class="size-3 rounded-full" />
          <span
            v-else
            class="flex rounded-full"
            :class="{ 'ring-[1.5px] ring-offset-1 ring-offset-(--ui-bg) ring-(--ui-text-highlighted)': item.mark.pr.pr.key === currentPrKey }"
          >
            <SidebarPrGlyph :tone="item.mark.pr.progress?.tone ?? null" />
          </span>
        </span>
      </AppTooltip>
    </div>
  </div>
</template>
