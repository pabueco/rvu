<script setup lang="ts">
import { isPrTab } from '@core/views/selection'

const { prTab } = useWorkspace()
const files = useFiles()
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
  {
    value: 'agent',
    label: 'Agent',
    shortcut: 'goAgent' as const,
    count: counts.agent.value,
  },
])

// Local and Difference have no pushes to compare, so there the pill has nothing to offer.
// The agent's answers are about the PR as it is, which "since" doesn't narrow.
const pickerDisabled = computed(
  () => prTab.value === 'agent' || (prTab.value === 'files' && files.source.value !== 'remote'),
)

function showTab(value: string | number) {
  if (isPrTab(value)) prTab.value = value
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
        <UIcon
          v-if="item.value === 'agent' && counts.agentBusy.value"
          name="i-lucide-loader-circle"
          class="size-3.5 animate-spin text-dimmed"
          aria-label="A review is running"
        />
      </template>
    </UTabs>

    <!-- Lifted off the border, so their boxes line up with the tab labels rather than the row. -->
    <div class="ms-auto flex shrink-0 items-center gap-1.5 pb-1.5">
      <DetailSincePill v-if="!pickerDisabled" />
      <DetailStartingPointMenu :disabled="pickerDisabled" />
    </div>
  </div>
</template>
