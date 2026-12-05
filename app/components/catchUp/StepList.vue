<script setup lang="ts">
import type { StartingPointChoice } from '@core/domain/startingPoint'
import { groupLabel, stepRow, stepStatus, type CatchUpGroup, type CatchUpStep } from '@core/views/catchUp'
import { sinceStatus } from '@core/views/filesSince'
import { CATCH_UP_BADGES } from '~/lib/badges'
import { summaryChanges } from '~/composables/usePrSummary'

// Catch up's steps in the card's groups, each marked by whether it's checked, read or still to do.
const { steps, current, visited, go } = useCatchUp()
const { findThread, viewer } = useWorkspace()
const { choice, pushes, pointPushes, fellBack } = useStartingPoint()
const { sourceFiles } = usePrFiles()

interface Row {
  key: string
  title: string
  mono: boolean
  note: string
  icon: string
  iconClass: string
  current: boolean
}

interface Group {
  key: CatchUpGroup
  label: string
  rows: Row[]
}

/** A starting head GitHub no longer has counts as All changes, as on the card. */
const shownChoice = computed<StartingPointChoice>(() => (fellBack.value ? { kind: 'all' } : choice.value))
const allChanges = computed(() => shownChoice.value.kind === 'all')
const hasCode = computed(() => steps.value.some(step => step.group === 'code'))

/** Catch up reads GitHub's version, so these are the files its file steps show. */
const files = computed(() => (sourceFiles.value.status === 'ready' ? sourceFiles.value.value : []))

function rowOf(step: CatchUpStep): Row {
  const status = stepStatus(step, visited.value)
  const row = stepRow(step, {
    view: step.kind === 'thread' ? findThread(step.threadKey) : null,
    file: step.kind === 'file' ? (files.value.find(file => file.path === step.path) ?? null) : null,
    viewer: viewer.value?.login ?? '',
    status,
    allChanges: allChanges.value,
  })
  const badge = CATCH_UP_BADGES[status]

  return { key: step.key, ...row, icon: badge.icon, iconClass: badge.text, current: step.key === current.value?.key }
}

/** The steps come group by group, so each group is a run of them. */
const groups = computed<Group[]>(() => {
  const list: Group[] = []

  for (const step of steps.value) {
    let group = list.at(-1)
    if (group?.key !== step.group) {
      const label = groupLabel(step.group, shownChoice.value, pushes.value, hasCode.value)
      group = { key: step.group, label, rows: [] }
      list.push(group)
    }
    group.rows.push(rowOf(step))
  }

  return list
})

/** While the comparison isn't in, or failed, why only the waiting steps are listed. */
const status = computed(() => {
  const changes = summaryChanges.value
  if (changes?.kind !== 'loading' && changes?.kind !== 'failed' && changes?.kind !== 'unknown_parent') return null

  return sinceStatus(changes, fellBack.value, pointPushes.value)
})

/** The status line sits under the waiting steps, so before the first group after them. */
const statusBefore = computed(() => groups.value.find(group => group.key !== 'waiting')?.key ?? null)

// The current row is the one kept, so moving with the keys scrolls it into view.
const currentRow = shallowRef<HTMLElement | null>(null)
function keepCurrent(row: Row, el: unknown) {
  if (row.current && el instanceof HTMLElement) currentRow.value = el
}
useScrollIntoView(currentRow, () => true)
</script>

<template>
  <nav class="min-h-0 overflow-y-auto p-2 space-y-4" aria-label="Steps">
    <template v-for="group in groups" :key="group.key">
      <AppTooltip v-if="status && group.key === statusBefore" :text="status.tip ?? undefined">
        <p class="px-2 text-sm text-muted">{{ status.text }}</p>
      </AppTooltip>

      <section>
        <h3 class="px-2 pb-1 text-sm font-medium text-muted">{{ group.label }}</h3>
        <button
          v-for="row in group.rows"
          :key="row.key"
          :ref="el => keepCurrent(row, el)"
          type="button"
          class="w-full flex items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors"
          :class="row.current ? 'list-item-selected' : 'hover:bg-elevated/50'"
          :aria-current="row.current ? 'step' : undefined"
          @click="go(row.key)"
        >
          <UIcon :name="row.icon" class="size-4 shrink-0 mt-0.5" :class="row.iconClass" />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-highlighted" :class="{ 'font-mono': row.mono }" :title="row.title">
              {{ row.title }}
            </span>
            <span v-if="row.note" class="block truncate text-muted">{{ row.note }}</span>
          </span>
        </button>
      </section>
    </template>
  </nav>
</template>
