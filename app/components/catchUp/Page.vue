<script setup lang="ts">
import type { BreadcrumbItem } from '@nuxt/ui'
import { useHotkeys } from '@tanstack/vue-hotkeys'

// Catch up on the PR, over both panes: its steps on the left and the one on screen on the right.
const { currentPr } = useWorkspace()
const { steps, current, unchecked, currentThread, currentFile, leave } = useCatchUp()
// Catch up's steps read the summary's comparison, which only this starts after a restart. Showing it after
// arriving at the PR is also looking at it, as for the card.
usePrSummary()

const breadcrumb = computed<BreadcrumbItem[]>(() => [
  { label: currentPr.value?.title, onClick: leave, class: 'cursor-pointer hover:text-default transition-colors' },
  { label: 'Catch up' },
])

/** The last step is where Catch up ends, so the bar counts the ones before it. */
const toGoThrough = computed(() => steps.value.filter(step => step.group !== 'then').length)
const checked = computed(() => toGoThrough.value - unchecked.value)

const position = computed(() => {
  const index = steps.value.findIndex(step => step.key === current.value?.key)
  return `${index + 1} of ${steps.value.length}`
})

// For now the last step shows only its title, in place of the review or the hand-off.
const END_TITLES = { review: 'Your review', handoff: 'Hand back to the agent' } as const
const endTitle = computed(() => {
  const step = current.value
  return step?.kind === 'review' || step?.kind === 'handoff' ? END_TITLES[step.kind] : null
})

// Escape leaves, unless something else used it first, such as an open menu. The editor's own
// Escape leaves the editor, and a second one then leaves Catch up.
useHotkeys([
  {
    hotkey: 'Escape',
    callback: leave,
    options: { ignoreInputs: true, ignoreDefaultPrevented: true },
  },
])
</script>

<template>
  <section class="flex-1 min-h-0 flex flex-col" aria-label="Catch up">
    <header class="h-14 shrink-0 flex items-center gap-4 px-4 border-b border-default">
      <UBreadcrumb :items="breadcrumb" color="neutral" class="min-w-0" :ui="{ link: 'text-xl' }" />
      <SummaryStartingPointMenu class="min-w-0 shrink-0" />
      <UProgress
        v-if="toGoThrough"
        :model-value="checked"
        :max="toGoThrough"
        color="success"
        class="w-40 shrink-0"
        aria-label="Steps checked"
      />
      <span class="shrink-0 text-xs tabular-nums text-muted">{{ position }}</span>
      <UButton label="Back to the PR" variant="soft" color="neutral" class="ms-auto shrink-0" @click="leave">
        <template #trailing>
          <ShortcutKeys keys="Escape" />
        </template>
      </UButton>
    </header>

    <div class="flex-1 min-h-0 flex">
      <CatchUpStepList class="w-[300px] shrink-0 border-e border-default" />

      <div class="flex-1 min-w-0 min-h-0 flex flex-col">
        <DetailThreadPane v-if="currentThread" :key="current?.key" :view="currentThread" />
        <template v-else-if="current?.kind === 'file'">
          <FilesFilePane v-if="currentFile" :file="currentFile" />
          <p v-else class="flex-1 flex items-center justify-center text-sm text-muted">Loading…</p>
        </template>
        <p v-else-if="endTitle" class="flex-1 flex items-center justify-center text-sm text-muted">
          {{ endTitle }}
        </p>
      </div>
    </div>
  </section>
</template>
