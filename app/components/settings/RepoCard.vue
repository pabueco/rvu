<script setup lang="ts">
import { PROVIDER_LABELS, type ProviderMode } from '@core/domain/prLinks'
import { useEditedText } from './editedText'
import { whenPicked } from './options'

const props = defineProps<{ repo: string }>()
const { checkouts, setCheckout, providerModeOf, providerOf, setProviderMode, removeRepo } = useWorkspace()

// Saved when left, not as you type: a new path reloads the repo's local branches.
const { text: checkout, commit: commitCheckout } = useEditedText(
  () => checkouts.value[props.repo] ?? '',
  text => setCheckout(props.repo, text.trim() || null),
)

const providerOptions: { label: string; value: ProviderMode }[] = [
  { label: 'Auto', value: 'auto' },
  { label: PROVIDER_LABELS.graphite, value: 'graphite' },
  { label: PROVIDER_LABELS.github, value: 'github' },
]
const pickProvider = whenPicked(providerOptions, mode => setProviderMode(props.repo, mode))

const providerNote = computed(() => {
  const name = PROVIDER_LABELS[providerOf(props.repo)]
  return providerModeOf(props.repo) === 'auto' ? `${name}, detected` : `${name}, set by hand`
})
</script>

<template>
  <SettingsSection>
    <div class="flex items-center gap-2 px-3 py-2">
      <h3 class="min-w-0 flex-1 truncate text-sm font-semibold text-highlighted">
        {{ repo }}
      </h3>
      <span class="text-xs text-muted">{{ providerNote }}</span>
      <UButton label="Remove repo" variant="ghost" color="error" @click="removeRepo(repo)" />
    </div>
    <SettingsRow
      v-slot="{ id }"
      label="Local checkout"
      description="Opens a thread’s file in your editor, runs actions, lists the repo’s worktrees and helps detect Graphite. Leave it empty to turn this off."
      stacked
    >
      <UInput
        :id="id"
        v-model="checkout"
        class="w-full"
        :ui="{ base: 'font-mono' }"
        placeholder="/Users/you/code/project"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        @change="commitCheckout"
      />
    </SettingsRow>
    <SettingsRow label="Provider" description="Where links lead, and how the checkout command works.">
      <UTabs
        :model-value="providerModeOf(repo)"
        :items="providerOptions"
        :content="false"
        variant="pill"
        color="neutral"
        :ui="{ list: 'w-auto' }"
        :aria-label="`Provider for ${repo}`"
        @update:model-value="pickProvider"
      />
    </SettingsRow>
  </SettingsSection>
</template>
