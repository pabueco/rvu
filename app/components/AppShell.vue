<script setup lang="ts">
useKeyboardShortcuts()

const { selection, currentPr } = useWorkspace()

const handle = 'before:transition-colors hover:before:bg-primary/40 active:before:bg-primary/60'
// The theme sizes panels to the viewport, which is too tall below the PR's header.
const root = 'min-h-0'

const headerSpansLanes = computed(() => selection.value.kind === 'pr' && currentPr.value !== null)
</script>

<template>
  <div class="h-full flex flex-col min-h-0 border-t border-default">
    <PushPrompts />
    <UDashboardGroup
      class="relative flex-1 min-h-0"
      storage="local"
      storage-key="codecomms-panes"
      unit="px"
    >
      <UDashboardPanel
        id="folders"
        resizable
        :default-size="300"
        :min-size="220"
        :max-size="520"
        :ui="{ handle }"
      >
        <SidebarAppSidebar />
      </UDashboardPanel>
      <div class="flex-1 min-w-0 min-h-0 flex flex-col">
        <DetailPrHeader v-if="headerSpansLanes" />
        <div class="flex-1 min-h-0 flex">
          <UDashboardPanel
            id="threads"
            resizable
            :default-size="380"
            :min-size="260"
            :max-size="680"
            :ui="{ root, handle }"
          >
            <ThreadsThreadList />
          </UDashboardPanel>
          <UDashboardPanel id="detail" :ui="{ root }">
            <DetailThreadDetail />
          </UDashboardPanel>
        </div>
      </div>
    </UDashboardGroup>
    <CommandBar />
  </div>
</template>
