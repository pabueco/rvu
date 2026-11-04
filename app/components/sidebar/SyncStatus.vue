<script setup lang="ts">
const { repos, syncStates, reloading } = useWorkspace()

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 15_000) })
onUnmounted(() => clearInterval(timer))

const text = computed(() => {
  const states = repos.value.map(r => syncStates.value[r]).filter(s => s !== undefined)
  if (!states.length) return null
  if (reloading.value) return 'Reloading…'
  if (states.some(s => s.offline)) return 'Offline, showing saved data'
  const failed = states.find(s => s.error)
  if (failed) return `Sync problem: ${failed.error}`
  const pending = states.reduce((n, s) => n + s.pending, 0)
  if (pending) return `Fetching threads, ${pending} PRs left`
  if (states.some(s => s.syncing && s.lastSyncedAt === null)) return 'Fetching PRs…'
  const last = Math.max(...states.map(s => s.lastSyncedAt ?? 0))
  if (!last) return null
  const seconds = Math.max(0, Math.round((now.value - last) / 1000))
  return seconds < 60 ? 'Up to date' : `Updated ${Math.round(seconds / 60)} min ago`
})
</script>

<template>
  <p v-if="text" class="truncate text-xs text-dimmed" :title="text" aria-live="polite">
    {{ text }}
  </p>
</template>
