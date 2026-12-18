<script setup lang="ts">
/** The search's content pane: the file at the line picked, the thread at the comment, or the agent item. */
const { picked, results, term, settings } = useSearch()
const files = useFiles()
const { itemOf } = useReports()

const file = computed(() => {
  const target = picked.value
  if (target?.kind !== 'file') return null

  // The pick itself is the line to reveal, so a reload of the files doesn't bring it back into view.
  const change = files.shownList.value.find(shown => shown.path === target.path)
  return change ? { change, reveal: target } : null
})

const item = computed(() => {
  const target = picked.value
  return target?.kind === 'item' ? itemOf(target.prKey, target.key) : null
})

const showsThread = computed(() => picked.value?.kind === 'thread')

// The search's matches are marked in what's picked, and not in the list beside it.
const root = useTemplateRef('root')
const { markTerm } = useFind()
/** Below two characters there's no search, and nothing to mark. */
const searching = computed(() => results.value !== null)
const marks = computed(() =>
  root.value && searching.value ? { term: term.value.trim(), options: settings.value, root: root.value } : null,
)
watch(marks, markTerm, { immediate: true })
onBeforeUnmount(() => markTerm(null))
</script>

<template>
  <section ref="root" class="h-full min-h-0 flex flex-col min-w-0" aria-label="Search result">
    <FilesFilePane v-if="file" :file="file.change" whole-change :reveal="file.reveal" />
    <AgentItem v-else-if="item" :item="item" />
    <div v-else-if="!showsThread" class="flex-1 flex items-center justify-center text-sm text-muted">
      Pick a result.
    </div>
    <!-- Always there, so it sees each thread picked and opens at the comment that matched. -->
    <DetailThreadDetail v-show="showsThread" />
  </section>
</template>
