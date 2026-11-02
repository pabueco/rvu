<script setup lang="ts">
import { STATE_LABELS } from '@core/domain/threadState'

const { selectedThread } = useWorkspace()
</script>

<template>
  <div class="h-full grid grid-cols-[300px_380px_minmax(0,1fr)] divide-x divide-default">
    <SidebarAppSidebar />
    <ThreadsThreadList />
    <section class="min-w-0 p-3 text-sm" aria-label="Thread detail">
      <template v-if="selectedThread">
        <p class="font-medium text-highlighted truncate">
          #{{ selectedThread.pr.number }} {{ selectedThread.pr.title }}
        </p>
        <p class="mt-1 text-xs text-muted">
          {{ STATE_LABELS[selectedThread.state] }}: {{ selectedThread.reason }}
        </p>
      </template>
      <p v-else class="text-muted">
        Select a thread.
      </p>
    </section>
  </div>
</template>
