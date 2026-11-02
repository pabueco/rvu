<script setup lang="ts">
const { snapshots, selectedPrKey } = useWorkspace()
const selected = computed(() => selectedPrKey.value ? snapshots.value.get(selectedPrKey.value) : null)
</script>

<template>
  <div class="h-full grid grid-cols-[300px_360px_1fr] divide-x divide-default">
    <SidebarAppSidebar />
    <section class="p-3 text-sm text-muted min-w-0">
      <template v-if="selected">
        <p class="font-medium text-default truncate">
          #{{ selected.pr.number }} {{ selected.pr.title }}
        </p>
        <p class="text-xs">
          {{ selected.threads.length }} threads, {{ selected.events.length }} events
        </p>
      </template>
      <template v-else>
        Threads
      </template>
    </section>
    <section class="p-3 text-sm text-muted min-w-0">
      Thread detail
    </section>
  </div>
</template>
