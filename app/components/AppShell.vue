<script setup lang="ts">
useKeyboardShortcuts()

const handle = 'before:transition-colors hover:before:bg-primary/40 active:before:bg-primary/60'
</script>

<template>
  <div class="h-full flex flex-col min-h-0">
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
      <UDashboardPanel
        id="threads"
        resizable
        :default-size="380"
        :min-size="260"
        :max-size="680"
        :ui="{ handle }"
      >
        <ThreadsThreadList />
      </UDashboardPanel>
      <UDashboardPanel id="detail">
        <DetailThreadDetail />
      </UDashboardPanel>
    </UDashboardGroup>
  </div>
</template>
