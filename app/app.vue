<script setup lang="ts">
import { ghStatus, insideTauri, type GhStatus } from '~/platform/tauri'

const status = ref<GhStatus | null>(null)
const checking = ref(false)
const error = ref<string | null>(null)

async function check() {
  checking.value = true
  error.value = null
  try {
    status.value = await ghStatus()
  }
  catch (e) {
    error.value = String(e)
  }
  finally {
    checking.value = false
  }
}

onMounted(() => {
  if (insideTauri()) check()
  else error.value = 'CodeComms needs the desktop shell. Start it with `pnpm dev`.'
})
</script>

<template>
  <UApp>
    <main v-if="error" class="h-full flex items-center justify-center p-8 text-sm text-muted select-text">
      {{ error }}
    </main>
    <template v-else-if="status">
      <AppShell v-if="status.installed && status.loggedIn" />
      <SetupScreen v-else :status="status" :checking="checking" @retry="check" />
    </template>
  </UApp>
</template>
