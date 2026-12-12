<script setup lang="ts">
import { questionRows } from '@core/views/questionList'

/** Agent › Questions' middle pane: the PR's questions, most recent activity first. */
const { prQuestions, selectedId } = useAgentQuestions()
const { findThread } = useWorkspace()

const rows = computed(() => questionRows(prQuestions.value, findThread))
</script>

<template>
  <section class="h-full min-h-0 flex flex-col min-w-0" aria-label="Questions">
    <header class="flex min-h-11 items-center gap-2 border-b border-default px-3 py-1.5">
      <h1 class="font-semibold text-highlighted">Questions</h1>
      <span v-if="rows.length" class="text-xs text-dimmed tabular-nums">{{ rows.length }}</span>
    </header>

    <div class="flex-1 min-h-0 overflow-y-auto p-1.5">
      <div v-if="!rows.length" class="px-2 py-6 text-center text-sm">
        <p class="text-toned">No questions yet</p>
        <p class="mt-1 text-muted">Ask agent on a thread, or on lines in Files.</p>
      </div>

      <div v-else class="space-y-0.5">
        <AgentQuestionRow
          v-for="row in rows"
          :key="row.id"
          :row="row"
          :selected="row.id === selectedId"
          @click="selectedId = row.id"
        />
      </div>
    </div>
  </section>
</template>
