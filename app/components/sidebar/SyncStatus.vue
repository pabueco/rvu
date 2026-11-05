<script setup lang="ts">
import { syncStatusText } from '@core/views/syncStatus'

const { repos, syncStates, reloading } = useWorkspace()

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 15_000) })
onUnmounted(() => clearInterval(timer))

const text = computed(() => syncStatusText(
  repos.value.map(r => syncStates.value[r]).filter(s => s !== undefined),
  reloading.value,
  now.value,
))
</script>

<template>
  <p v-if="text" class="truncate text-xs text-dimmed" :title="text" aria-live="polite">
    {{ text }}
  </p>
</template>
