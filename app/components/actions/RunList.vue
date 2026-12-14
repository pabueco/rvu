<script setup lang="ts">
import type { Review } from '@core/agents/review'
import { folderEmptyMessage } from '@core/views/folders'
import { entryKey, entryRoleCounts, prNumberOf } from '@core/views/runList'

const { runs, folderEntryList: listed, folderEntryTree: nodes, selectedRunId } = useActionRuns()
const { reviews } = useAgentReviews()
const { roleOf, prHeaderOf } = useWorkspace()
const { folderFilters } = usePreferences()

const now = useNow()

const counts = computed(() => entryRoleCounts(runs.value, reviews.value, roleOf.value))

/** A review remembers no PR title, so once the PR is gone it goes by its number. */
const reviewPrTitle = (review: Review) => prHeaderOf(review.prKey)?.title ?? `#${prNumberOf(review.prKey)}`
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Actions">
    <ThreadsFolderHeader folder-id="actions" :count="listed.length" :role-counts="counts" />

    <div class="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-2">
      <p v-if="!listed.length" class="px-2 py-6 text-center text-sm text-muted">
        {{ folderEmptyMessage('actions', folderFilters.actions) }}
      </p>

      <ThreadsGroupTree v-else-if="nodes" :nodes="nodes" :item-key="entryKey" :header-of="prHeaderOf">
        <template #item="{ item: entry, withTitle }">
          <ActionsRunCard
            v-if="entry.kind === 'run'"
            :run="entry.run"
            :now="now"
            :selected="entry.run.id === selectedRunId"
            in-folder
            @select="selectedRunId = entry.run.id"
          >
            <ActionsRunPrTitle v-if="withTitle" :run="entry.run" class="mb-1" />
          </ActionsRunCard>
          <AgentReviewCard v-else :review="entry.review" :now="now">
            <ThreadsPrTitleRow v-if="withTitle" :title="reviewPrTitle(entry.review)" class="mb-1" />
          </AgentReviewCard>
        </template>
      </ThreadsGroupTree>

      <div v-else class="space-y-0.5">
        <template v-for="entry in listed" :key="entryKey(entry)">
          <ActionsRunCard
            v-if="entry.kind === 'run'"
            :run="entry.run"
            :now="now"
            :selected="entry.run.id === selectedRunId"
            in-folder
            @select="selectedRunId = entry.run.id"
          >
            <ActionsRunPrTitle :run="entry.run" class="mb-1" />
          </ActionsRunCard>
          <AgentReviewCard v-else :review="entry.review" :now="now">
            <ThreadsPrTitleRow :title="reviewPrTitle(entry.review)" class="mb-1" />
          </AgentReviewCard>
        </template>
      </div>
    </div>
  </section>
</template>
