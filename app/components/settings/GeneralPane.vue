<script setup lang="ts">
import { DEFAULT_NAMING_STYLE, MAX_NAMING_STYLE_LENGTH } from '@core/domain/stackNames'
import { openAtLogin } from '~/platform/tauri'
import { useEditedText } from './editedText'

const { showInMenuBar, setShowInMenuBar } = useWorkspace()
const { providers, providerId, status, ready, setProvider, refreshStatus } = useLlm()
const { regenerateStackNames, namingStyle, setNamingStyle } = useStackNames()
const toast = useToast()

const startsAtLogin = ref(false)
void openAtLogin.get().then(on => {
  startsAtLogin.value = on
})
// It may have been installed or turned on since the app started.
void refreshStatus()

async function setStartsAtLogin(on: boolean) {
  try {
    await openAtLogin.set(on)
    startsAtLogin.value = on
  } catch (e) {
    toast.add({ title: `Couldn’t change this: ${e instanceof Error ? e.message : String(e)}`, color: 'error' })
  }
}

const providerOptions = computed(() => [
  ...providers.map(p => ({ label: p.label, value: p.id })),
  { label: 'Off', value: LLM_OFF },
])

const statusText = computed(() => {
  switch (status.value?.kind) {
    case 'ready':
      return 'Ready'
    case 'not_installed':
      return status.value.hint
    case 'unavailable':
      return status.value.reason
    default:
      return 'Checking…'
  }
})

// Saved empty while it's the default, so a better default reaches everyone who didn't change it.
const { text: style, commit: commitStyle } = useEditedText(
  () => namingStyle.value || DEFAULT_NAMING_STYLE,
  text => setNamingStyle(text.trim() === DEFAULT_NAMING_STYLE ? '' : text),
  text => text.length <= MAX_NAMING_STYLE_LENGTH,
)
const styleTooLong = computed(() => style.value.length > MAX_NAMING_STYLE_LENGTH)

function resetStyle() {
  style.value = DEFAULT_NAMING_STYLE
  commitStyle()
}

const statusDot = computed(() => {
  if (!status.value) return 'bg-accented'
  return ready.value ? 'bg-success' : 'bg-warning'
})
</script>

<template>
  <SettingsSection label="Startup">
    <SettingsRow
      v-slot="{ id }"
      label="Open at login"
      description="Starts in the background, without opening the window."
    >
      <USwitch :id="id" :model-value="startsAtLogin" @update:model-value="setStartsAtLogin" />
    </SettingsRow>
    <SettingsRow
      v-slot="{ id }"
      label="Show in the menu bar"
      description="The inbox and its count, a click away from any app."
    >
      <USwitch :id="id" :model-value="showInMenuBar" @update:model-value="setShowInMenuBar" />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Stack names">
    <SettingsRow
      v-slot="{ id }"
      label="Name stacks with"
      :description="
        providerId === LLM_OFF
          ? 'Stacks keep their numbered names.'
          : 'Names each stack from its PR titles. Titles stay on this Mac.'
      "
    >
      <USelect
        :id="id"
        :model-value="providerId"
        :items="providerOptions"
        class="w-44"
        @update:model-value="setProvider"
      />
    </SettingsRow>
    <SettingsRow v-if="providerId !== LLM_OFF">
      <p class="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted" role="status">
        <span class="size-2 shrink-0 rounded-full" :class="statusDot" />
        {{ statusText }}
      </p>
      <UButton
        v-if="ready"
        label="Rename all stacks"
        size="sm"
        variant="soft"
        color="neutral"
        @click="regenerateStackNames"
      />
    </SettingsRow>
    <SettingsRow v-if="providerId !== LLM_OFF" v-slot="{ id }" label="Naming instructions" stacked>
      <UTextarea
        :id="id"
        v-model="style"
        class="w-full"
        :ui="{ base: 'font-mono text-xs' }"
        :rows="6"
        autoresize
        :maxrows="16"
        :color="styleTooLong ? 'error' : undefined"
        :highlight="styleTooLong"
        spellcheck="false"
        @change="commitStyle"
      />
      <div class="flex items-start gap-3">
        <p v-if="styleTooLong" class="flex-1 text-xs text-error">
          {{ style.length - MAX_NAMING_STYLE_LENGTH }} characters too long, so it isn’t saved.
        </p>
        <p v-else class="flex-1 text-xs text-muted">
          How names should read, best with an example. The rules for the answer’s format, and that PR titles are only
          data, are always added. New names follow these; Rename all stacks redoes the ones you have.
        </p>
        <UButton
          label="Reset"
          variant="ghost"
          color="neutral"
          :disabled="style === DEFAULT_NAMING_STYLE"
          @click="resetStyle"
        />
      </div>
    </SettingsRow>
  </SettingsSection>
</template>
