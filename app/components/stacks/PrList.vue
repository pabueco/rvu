<script setup lang="ts">
import type { Turn } from '@core/domain/stackTurn'
import type { SharedFacts, StackPr } from '@core/views/stacks'
import { ROW_COLUMNS } from '~/lib/rowColumns'
import { laneX, railGeometry } from './stackGeometry'

// A stack's PRs, top first, each a PR row whose glyph sits on a rail that shows what
// it's stacked on. Side branches get lanes of their own, and their line curves into
// their parent. The rail ends at the branch the stack goes into, and under its stack's
// row it starts at that row's icon.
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
  /** What every PR has, which the rows leave out, see `StacksPrRow`. */
  shared?: SharedFacts
  /** The list sits under its stack's row, as on the Overview, so the rail starts at that row's icon. */
  underStackRow?: boolean
}>()
const emit = defineEmits<{ open: [prKey: string]; toggle: [prKey: string, range: boolean] }>()

const rail = computed(() => railGeometry(props.members, { fromAbove: props.underStackRow }))
</script>

<template>
  <div class="relative">
    <svg
      class="pointer-events-none absolute left-0 top-0 z-10 overflow-visible text-(--ui-border-accented)"
      :width="rail.railWidth"
      :height="rail.trunkY + 6"
      aria-hidden="true"
    >
      <path v-for="(d, i) in rail.paths" :key="i" :d="d" fill="none" stroke="currentColor" stroke-width="1.5" />
      <rect :x="laneX(0) - 4" :y="rail.trunkY - 4" width="8" height="8" rx="2" class="fill-(--ui-text-dimmed)" />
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
          :shared="shared"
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
