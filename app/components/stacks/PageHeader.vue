<script setup lang="ts">
import { isStackTab } from '@core/views/selection'

// The stack page's header across both panes: the bar, the stack's facts and chips, and its tabs.
const { selectedStack: stack, stackTab, sidebar } = useWorkspace()
const { page } = useStacks()
const { highlight, cursor, open } = page
const commands = useStackCommands()
// On every tab, so arriving counts as looking at the stack (spec §7).
usePrSummary()
const tabCounts = usePrTabCounts()
const search = useSearch()

// The highlight is shared with the list, and leaving the page mustn't carry it to the next stack.
onUnmounted(() => {
  highlight.value = null
})

const crumbs = computed(() => {
  if (!stack.value) return []
  // As the sidebar does, the repo is only named once there's more than one.
  const repo = sidebar.value.length > 1 ? [{ label: stack.value.repo }] : []
  return [...repo, { label: stack.value.title, glyph: { kind: 'stack', tone: stack.value.tone } as const }]
})

const menu = [
  [
    { label: 'Copy name', icon: 'i-lucide-text-cursor', onSelect: () => void commands.copyName() },
    { label: 'Copy links to the PRs', icon: 'i-lucide-link', onSelect: () => void commands.copyLinks() },
    { label: 'Copy checkout command', icon: 'i-lucide-terminal', onSelect: () => void commands.copyCheckout() },
    {
      label: 'Copy local checkout command',
      icon: 'i-lucide-terminal',
      onSelect: () => void commands.copyLocalCheckout(),
    },
  ],
  [{ label: 'Refresh', icon: 'i-lucide-refresh-cw', onSelect: () => void commands.refresh() }],
]

const tabs = computed(() => [
  {
    value: 'prs',
    label: 'PRs',
    tooltip: 'Show the stack’s PRs',
    shortcut: 'goStackPrs' as const,
    count: stack.value?.members.length,
  },
  {
    value: 'conversation',
    label: 'Conversation',
    tooltip: undefined,
    shortcut: 'goConversation' as const,
    count: tabCounts.conversation.value,
  },
  {
    value: 'files',
    label: 'Files',
    tooltip: undefined,
    shortcut: 'goFiles' as const,
    count: tabCounts.files.value,
  },
  // Only while there's a search, which its × ends.
  ...(search.active.value
    ? [
        {
          value: 'search',
          label: 'Search',
          tooltip: undefined,
          shortcut: 'goSearch' as const,
          count: String(search.matchCount.value ?? ''),
        },
      ]
    : []),
])

function showTab(value: string | number) {
  if (isStackTab(value)) stackTab.value = value
}
</script>

<template>
  <div v-if="stack" class="shrink-0">
    <PageBar :items="crumbs" :menu="menu">
      <!-- Only Conversation with a thread open has a PR on screen, so only there does the button show. -->
      <ActionsPanelButton />
    </PageBar>

    <header class="border-b border-default px-4 pt-2.5" aria-label="Stack">
      <StacksHeader :stack="stack" :current-pr-key="cursor" @highlight="highlight = $event" @open="open" />

      <!-- On the header's bottom edge, so the selected tab's line sits on its border. -->
      <div class="mt-5 -ms-2 flex items-center gap-2">
        <UTabs
          :model-value="stackTab"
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
          aria-label="What to show of the stack"
          @update:model-value="showTab"
        >
          <template #default="{ item }">
            <AppTooltip :text="item.tooltip" :shortcut="item.shortcut">
              <span>{{ item.label }}</span>
            </AppTooltip>
          </template>
          <template #trailing="{ item }">
            <span v-if="item.count" class="font-normal text-dimmed font-mono">{{ item.count }}</span>
            <SearchCloseButton v-if="item.value === 'search'" />
          </template>
        </UTabs>

        <!-- Lifted off the border, so its box lines up with the tab labels rather than the row. On
             every tab and a button tall, so switching tabs doesn't move the page. -->
        <div class="ms-auto box-content flex h-8 shrink-0 items-center gap-1.5 pb-1.5">
          <StacksSelectButton v-if="stackTab === 'prs'" />
          <!-- The search's results are about the stack as it is, which "since" doesn't narrow. -->
          <template v-else>
            <DetailSincePill v-if="stackTab !== 'search'" />
            <DetailStartingPointMenu :disabled="stackTab === 'search'" />
          </template>
        </div>
      </div>
    </header>
  </div>
</template>
