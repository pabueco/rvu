<script setup lang="ts">
const { currentPr, currentStack, prTab, threads } = useWorkspace()
const files = usePrFiles()
// On every tab of a PR page, so arriving counts as looking (spec §1).
usePrSummary()
const { listedCount } = useConversationSince()

/** How many files were seen: since a starting point, of those changed since then. */
const filesCount = computed(() => {
  const changed = files.changedProgress.value
  if (changed) return `${changed.seen}/${changed.total}`

  const progress = files.progress.value
  if (progress?.total) return `${progress.seen}/${progress.total}`

  // Until the files are in, how many were seen isn't known, but the total already is.
  const changedFiles = currentPr.value?.stats?.changedFiles
  return changedFiles ? `?/${changedFiles}` : undefined
})

const tabs = computed(() => {
  const pr = currentPr.value
  const threadCount =
    listedCount.value ??
    threads.value.filter(view => view.pr.key === pr?.key && view.thread.kind !== 'description').length
  return [
    {
      value: 'conversation',
      label: 'Conversation',
      shortcut: 'goConversation' as const,
      count: threadCount,
    },
    {
      value: 'files',
      label: 'Files',
      shortcut: 'goFiles' as const,
      count: filesCount.value,
    },
    // Only a PR in a stack has one.
    ...(currentStack.value
      ? [
          {
            value: 'stack',
            label: 'Stack',
            shortcut: 'goStack' as const,
            count: currentStack.value.members.length,
          },
        ]
      : []),
  ]
})

// The Stack tab lists PRs, not changes, and Local and Difference have no pushes to compare.
const showsPicker = computed(() => prTab.value !== 'stack')
const pickerDisabled = computed(() => prTab.value === 'files' && files.source.value !== 'remote')

function showTab(value: string | number) {
  if (value === 'conversation' || value === 'files' || value === 'stack') prTab.value = value
}
</script>

<template>
  <!-- On the header's bottom edge, so the selected tab's line sits on its border. -->
  <div class="mt-5 -ms-2 flex items-center gap-2">
    <UTabs
      :model-value="prTab"
      :items="tabs"
      :content="false"
      variant="link"
      color="neutral"
      class="min-w-0"
      :ui="{
        root: 'items-start',
        list: 'w-auto border-b-0 p-0',
        trigger: 'px-2 pt-1 pb-2',
      }"
      aria-label="What to show of the PR"
      @update:model-value="showTab"
    >
      <template #default="{ item }">
        <AppTooltip :shortcut="item.shortcut">
          <span>{{ item.label }}</span>
        </AppTooltip>
      </template>
      <template #trailing="{ item }">
        <span v-if="item.count" class="font-normal text-dimmed font-mono">{{ item.count }}</span>
      </template>
    </UTabs>

    <div class="ms-auto flex shrink-0 items-center gap-1.5">
      <DetailStartingPointMenu v-if="showsPicker" :disabled="pickerDisabled" />
    </div>
  </div>
</template>
