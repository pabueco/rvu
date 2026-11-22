<script setup lang="ts">
import { openAtLogin } from '~/platform/tauri'

const { showInMenuBar, setShowInMenuBar } = useWorkspace()
const { providers, providerId, status, ready, setProvider, refreshStatus } = useLlm()
const { regenerateStackNames } = useStackNames()
const toast = useToast()

const startsAtLogin = ref(false)
void openAtLogin.get().then((on) => { startsAtLogin.value = on })
// It may have been installed or turned on since the app started.
void refreshStatus()

async function setStartsAtLogin(on: boolean) {
  try {
    await openAtLogin.set(on)
    startsAtLogin.value = on
  }
  catch (e) {
    toast.add({ title: `Couldn’t change this: ${e instanceof Error ? e.message : String(e)}`, color: 'error' })
  }
}

const providerOptions = computed(() => [
  ...providers.map(p => ({ label: p.label, value: p.id })),
  { label: 'Off', value: LLM_OFF },
])

const statusText = computed(() => {
  switch (status.value?.kind) {
    case 'ready': return 'Ready'
    case 'not_installed': return status.value.hint
    case 'unavailable': return status.value.reason
    default: return 'Checking…'
  }
})

const statusDot = computed(() => {
  if (!status.value) return 'bg-accented'
  return ready.value ? 'bg-success' : 'bg-warning'
})
</script>

<template>
  <SettingsSection label="Startup">
    <SettingsRow v-slot="{ id }" label="Open at login" description="Starts in the background, without opening the window.">
      <USwitch :id="id" :model-value="startsAtLogin" @update:model-value="setStartsAtLogin" />
    </SettingsRow>
    <SettingsRow v-slot="{ id }" label="Show in the menu bar" description="The inbox and its count, a click away from any app.">
      <USwitch :id="id" :model-value="showInMenuBar" @update:model-value="setShowInMenuBar" />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Stack names">
    <SettingsRow
      v-slot="{ id }"
      label="Name stacks with"
      :description="providerId === LLM_OFF ? 'Stacks keep their numbered names.' : 'Names each stack from its PR titles. Titles stay on this Mac.'"
    >
      <USelect :id="id" :model-value="providerId" :items="providerOptions" class="w-44" @update:model-value="setProvider" />
    </SettingsRow>
    <SettingsRow v-if="providerId !== LLM_OFF">
      <p class="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted" role="status">
        <span class="size-2 shrink-0 rounded-full" :class="statusDot" />
        {{ statusText }}
      </p>
      <UButton v-if="ready" label="Rename all stacks" size="sm" variant="soft" color="neutral" @click="regenerateStackNames" />
    </SettingsRow>
  </SettingsSection>
</template>
