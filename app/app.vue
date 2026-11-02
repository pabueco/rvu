<script setup lang="ts">
import { ghStatus, insideTauri, type GhStatus } from '~/platform/tauri'

const { phase, failure, start } = useWorkspace()

const status = ref<GhStatus | null>(null)
const checking = ref(false)
const error = ref<string | null>(null)

const ready = computed(() => status.value?.installed && status.value.loggedIn)

async function check() {
  checking.value = true
  error.value = null
  try {
    status.value = await ghStatus()
    if (ready.value) await start()
  }
  catch (e) {
    error.value = String(e)
  }
  finally {
    checking.value = false
  }
}

onMounted(() => {
  if (insideTauri()) void check()
  else error.value = 'CodeComms needs the desktop shell. Start it with `pnpm dev`.'
})

// GitHub rejected the token, so `gh` looks logged in but isn't usable.
const rejected = computed<GhStatus | null>(() =>
  phase.value === 'auth_failed' && status.value
    ? { ...status.value, loggedIn: false, message: failure.value }
    : null)
</script>

<template>
  <UApp>
    <main v-if="error" class="h-full flex items-center justify-center p-8 text-sm text-muted select-text">
      {{ error }}
    </main>
    <template v-else-if="status">
      <SetupScreen v-if="!ready" :status="status" :checking="checking" @retry="check" />
      <SetupScreen v-else-if="rejected" :status="rejected" :checking="checking" @retry="check" />
      <main v-else-if="phase === 'failed'" class="h-full flex items-center justify-center p-8 text-sm text-muted select-text">
        {{ failure }}
      </main>
      <AppShell v-else-if="phase === 'ready'" />
    </template>
  </UApp>
</template>
