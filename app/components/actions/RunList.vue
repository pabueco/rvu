<script setup lang="ts">
import { folderEmptyMessage } from '@core/views/folders'
import { folderRuns, runRoleCounts } from '@core/views/runList'
import { groupByStackAndPr } from '@core/views/threadGroups'

// The Actions folder's middle pane: every run in the history.
const { runs, selectedRunId } = useActionRuns()
const { folderViews, folderFilters, roleOf, stackOf, prHeaderOf } = useWorkspace()

const now = useNow()

const listed = computed(() => folderRuns(runs.value, folderFilters.value.actions, roleOf.value))
const counts = computed(() => runRoleCounts(runs.value, roleOf.value))
const nodes = computed(() => folderViews.value.actions === 'grouped'
  ? groupByStackAndPr(listed.value, run => run.prKey, stackOf.value)
  : null)
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Actions">
    <ThreadsFolderHeader folder-id="actions" :count="listed.length" :role-counts="counts" />
    <div class="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-2">
      <p v-if="!listed.length" class="px-2 py-6 text-center text-sm text-muted">
        {{ folderEmptyMessage('actions', folderFilters.actions) }}
      </p>
      <ThreadsGroupTree v-else-if="nodes" :nodes="nodes" :item-key="run => run.id" :header-of="prHeaderOf">
        <template #item="{ item: run, withTitle }">
          <ActionsRunCard :run="run" :now="now" :selected="run.id === selectedRunId" in-folder @select="selectedRunId = run.id">
            <ActionsRunPrTitle v-if="withTitle" :run="run" class="mb-1" />
          </ActionsRunCard>
        </template>
      </ThreadsGroupTree>
      <div v-else class="space-y-0.5">
        <ActionsRunCard
          v-for="run in listed"
          :key="run.id"
          :run="run"
          :now="now"
          :selected="run.id === selectedRunId"
          in-folder
          @select="selectedRunId = run.id"
        >
          <ActionsRunPrTitle :run="run" class="mb-1" />
        </ActionsRunCard>
      </div>
    </div>
  </section>
</template>
