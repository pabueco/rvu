<script setup lang="ts">
import { isStatusLoading } from '@core/views/sidebar'
import { stripLayout, type StackPr, type StackView } from '@core/views/stacks'
import {
  placeStrip,
  prsOf,
  STRIP_MARK_HEIGHT,
  STRIP_TRUNK,
  STRIP_TRUNK_X,
  stripHeight,
  stripPaths,
  stripRowTop,
  stripRowY,
  type Placed,
} from './stackGeometry'

// A stack left to right, trunk first, one glyph per PR. Each mark is only as wide as
// it needs, a run's pill growing with its count, and the lines run between their edges.
const props = defineProps<{ stack: StackView; currentPrKey?: string | null }>()
const emit = defineEmits<{ open: [prKey: string] }>()
const { prLoad } = useWorkspace()

const layout = computed(() => placeStrip(stripLayout(props.stack.members, props.currentPrKey ?? null)))
const height = computed(() => stripHeight(layout.value.mainRow))
const paths = computed(() => stripPaths(layout.value))

const loading = (pr: StackPr) => isStatusLoading(pr, prLoad.value)

/** Marks the current PR. */
const CURRENT_RING = 'ring-[1.5px] ring-offset-1 ring-offset-(--ui-bg) ring-(--ui-text-highlighted)'

const markStyle = (item: Placed<StackPr>) => ({
  left: `${item.left}px`,
  top: `${stripRowTop(item.row)}px`,
  width: `${item.width}px`,
  height: `${STRIP_MARK_HEIGHT}px`,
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
        :x="STRIP_TRUNK_X - STRIP_TRUNK / 2"
        :y="stripRowY(layout.mainRow) - STRIP_TRUNK / 2"
        :width="STRIP_TRUNK"
        :height="STRIP_TRUNK"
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
            <PrGlyph
              :tone="item.mark.prs[0]!.progress?.tone ?? null"
              :approved="item.mark.prs[0]!.progress?.approved"
              class="scale-75"
            />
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
          <PrGlyph :tone="item.mark.pr.progress?.tone ?? null" :approved="item.mark.pr.progress?.approved" />
        </button>
      </span>
    </StacksMarkPopover>
  </div>
</template>
