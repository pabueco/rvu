<script setup lang="ts">
import type { Turn } from '@core/domain/stackTurn'
import type { StackPr } from '@core/views/stacks'
import { GLYPH_X, LANE, ROW_COLUMNS, ROW_HEIGHT } from '~/rowColumns'

// A stack's PRs, top first, each a PR row whose glyph sits on a rail that shows what
// it's stacked on. Side branches get lanes of their own, and their line curves into
// their parent. The rail ends at the branch the stack goes into.
const props = defineProps<{
  members: StackPr[]
  currentPrKey?: string | null
  /** Dims the PRs in other turns. */
  highlight?: Turn | null
  /** What the rows' time says, see `StacksPrRow`. */
  time?: 'updated' | 'waiting'
  /** Picking PRs to change together, see `StacksPrRow`. */
  selecting?: boolean
  selectedKeys?: ReadonlySet<string>
}>()
const emit = defineEmits<{ open: [prKey: string]; toggle: [prKey: string, range: boolean] }>()

const TRUNK = 24
/** How far a line stays clear of a glyph's center. */
const CLEAR = 9

const laneX = (depth: number) => GLYPH_X + depth * LANE
const rowY = (index: number) => index * ROW_HEIGHT + ROW_HEIGHT / 2
const railWidth = computed(() => laneX(Math.max(0, ...props.members.map(m => m.branchDepth))) + 12)
const trunkY = computed(() => props.members.length * ROW_HEIGHT + TRUNK / 2)

/** Line segments between glyphs, so a line never runs under one. */
const paths = computed(() => {
  const index = new Map(props.members.map((m, i) => [m.pr.key, i]))
  const segments: string[] = []
  props.members.forEach((member, i) => {
    const parentIndex = member.parentKey ? index.get(member.parentKey) : undefined
    const x = laneX(member.branchDepth)
    const from = rowY(i) + CLEAR
    if (parentIndex === undefined) {
      segments.push(`M${x} ${from} V${trunkY.value - 5}`)
      return
    }
    const parentX = laneX(props.members[parentIndex]!.branchDepth)
    const to = rowY(parentIndex) - CLEAR
    if (parentX === x) segments.push(`M${x} ${from} V${to}`)
    else segments.push(`M${x} ${from} V${to - 12} C${x} ${to - 2} ${parentX} ${to - 8} ${parentX} ${to}`)
  })
  return segments
})
</script>

<template>
  <div class="relative">
    <svg
      class="pointer-events-none absolute left-0 top-0 z-10 text-(--ui-border-accented)"
      :width="railWidth"
      :height="trunkY + 6"
      aria-hidden="true"
    >
      <path v-for="(d, i) in paths" :key="i" :d="d" fill="none" stroke="currentColor" stroke-width="1.5" />
      <rect :x="laneX(0) - 4" :y="trunkY - 4" width="8" height="8" rx="2" class="fill-(--ui-text-dimmed)" />
    </svg>

    <ol>
      <li v-for="member in members" :key="member.pr.key">
        <StacksPrRow
          :item="member"
          :current="member.pr.key === currentPrKey"
          :dimmed="Boolean(highlight && member.turn !== highlight)"
          :time="time"
          :selecting="selecting"
          :selected="selectedKeys?.has(member.pr.key)"
          @open="emit('open', member.pr.key)"
          @toggle="emit('toggle', member.pr.key, $event)"
        />
      </li>
    </ol>
    <!-- The base branch sits where titles start, under the trunk's square. -->
    <div :class="ROW_COLUMNS" class="h-6 font-mono text-xs text-muted">
      <span class="col-start-3">{{ members.at(-1)?.pr.baseRef }}</span>
    </div>
  </div>
</template>
