<script setup lang="ts">
import { isRunning } from '@core/actions/run'

// The runs of the PR on screen, with the selected one's terminal below them.
const { currentPrRuns, selectedRunId, setPanelCollapsed, clearFinished, starting } = useActionRuns()
const { currentPr } = useWorkspace()

const now = useNow()

const selected = computed(() => currentPrRuns.value.find(run => run.id === selectedRunId.value) ?? null)
const hasFinished = computed(() => currentPrRuns.value.some(run => !isRunning(run)))

const WIDTH_KEY = 'codecomms-run-panel-width'
const MIN_WIDTH = 340
const width = ref(readWidth())

function readWidth(): number {
  try {
    return Math.max(MIN_WIDTH, Number(localStorage.getItem(WIDTH_KEY)) || 460)
  }
  catch {
    return 460
  }
}

/** The handle is on the left edge, so dragging left widens it. Nuxt UI's panels only resize from the right. */
function startResize(event: PointerEvent) {
  const startX = event.clientX
  const startWidth = width.value
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  const move = (e: PointerEvent) => { width.value = Math.max(MIN_WIDTH, startWidth + startX - e.clientX) }
  const stop = () => {
    target.removeEventListener('pointermove', move)
    try {
      localStorage.setItem(WIDTH_KEY, String(width.value))
    }
    catch {
      // It keeps this width until the app restarts.
    }
  }
  target.addEventListener('pointermove', move)
  target.addEventListener('pointerup', stop, { once: true })
}
</script>

<template>
  <aside
    class="relative min-w-0 min-h-0 flex flex-col border-s border-default"
    :style="{ flex: `0 1 ${width}px`, minWidth: `${MIN_WIDTH}px` }"
    :aria-label="`Runs on #${currentPr?.number}`"
  >
    <div
      role="separator"
      aria-orientation="vertical"
      class="absolute inset-y-0 -left-1 z-10 w-2 cursor-ew-resize touch-none transition-colors hover:bg-primary/40 active:bg-primary/60"
      @pointerdown="startResize"
    />
    <header class="flex items-center gap-2 px-3 py-1.5 border-b border-default">
      <h2 class="flex-1 text-sm font-semibold text-highlighted">
        Runs on #{{ currentPr?.number }}
      </h2>
      <UButton
        v-if="hasFinished"
        label="Clear finished"
        size="xs"
        variant="ghost"
        color="neutral"
        @click="currentPr && clearFinished(currentPr.key)"
      />
      <AppTooltip shortcut="toggleRunPanel">
        <UButton
          icon="i-lucide-panel-right-close"
          size="xs"
          variant="ghost"
          color="neutral"
          aria-label="Hide the runs"
          @click="setPanelCollapsed(true)"
        />
      </AppTooltip>
    </header>

    <div class="max-h-[40%] shrink-0 overflow-y-auto p-1.5 space-y-0.5 border-b border-default">
      <ActionsRunCard
        v-for="run in currentPrRuns"
        :key="run.id"
        :run="run"
        :now="now"
        :selected="run.id === selectedRunId"
        @select="selectedRunId = run.id"
      />
    </div>

    <template v-if="selected">
      <ActionsRunHeader :run="selected" :now="now" />
      <div class="flex-1 min-h-0 px-2 pb-2">
        <p v-if="starting.has(selected.id)" class="px-1 text-xs text-muted">
          Starting…
        </p>
        <ActionsRunTerminal v-else :key="selected.id" :run="selected" />
      </div>
    </template>
  </aside>
</template>
