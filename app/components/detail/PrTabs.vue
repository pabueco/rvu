<script setup lang="ts">
const { currentStack, prTab } = useWorkspace()
const files = usePrFiles()
// On every tab of a PR page, so arriving counts as looking (spec §1).
usePrSummary()
const counts = usePrTabCounts()

const tabs = computed(() => [
  {
    value: 'conversation',
    label: 'Conversation',
    shortcut: 'goConversation' as const,
    count: counts.conversation.value,
  },
  {
    value: 'files',
    label: 'Files',
    shortcut: 'goFiles' as const,
    count: counts.files.value,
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
])

// The Stack tab lists PRs, not changes, and Local and Difference have no pushes to compare,
// so there the pill has nothing to offer.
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

    <!-- Lifted off the border, so their boxes line up with the tab labels rather than the row. -->
    <div v-if="showsPicker" class="ms-auto flex shrink-0 items-center gap-1.5 pb-1.5">
      <DetailSincePill v-if="!pickerDisabled" />
      <DetailStartingPointMenu :disabled="pickerDisabled" />
    </div>
  </div>
</template>
