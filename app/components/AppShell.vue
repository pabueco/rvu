<script setup lang="ts">
useKeyboardShortcuts()
</script>

<template>
  <div class="h-full flex flex-col min-h-0">
    <PushPrompts />
    <div class="flex-1 min-h-0 grid grid-cols-[300px_380px_minmax(0,1fr)] divide-x divide-default">
      <SidebarAppSidebar />
      <ThreadsThreadList />
      <DetailThreadDetail />
    </div>
  </div>
</template>
