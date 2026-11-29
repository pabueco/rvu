<script setup lang="ts">
import { PROVIDER_MODE_LABELS, providerNote } from '@core/domain/prLinks'
import { CHECKOUT_DESCRIPTION } from '~/lib/checkout'

const props = defineProps<{ repo: string }>()
const { setCheckout, providerModeOf, providerOf, setProviderMode, removeRepo } = useWorkspace()
const { checkouts } = usePreferences()
const { chooseCheckout } = useChooseCheckout()

// Saved when left, not as you type: a new path reloads the repo's local branches.
const { text: checkout, commit: commitCheckout } = useEditedText(
  () => checkouts.value[props.repo] ?? '',
  text => setCheckout(props.repo, text.trim() || null),
)

const providerOptions = (['auto', 'graphite', 'github'] as const).map(value => ({
  label: PROVIDER_MODE_LABELS[value],
  value,
}))

const note = computed(() => providerNote(providerOf(props.repo), providerModeOf(props.repo)))
</script>

<template>
  <SettingsSection>
    <div class="flex items-center gap-2 px-3 py-2">
      <h3 class="min-w-0 flex-1 truncate text-sm font-semibold text-highlighted">
        {{ repo }}
      </h3>
      <span class="text-xs text-muted">{{ note }}</span>
      <UButton label="Remove repo" variant="ghost" color="error" @click="removeRepo(repo)" />
    </div>

    <SettingsRow v-slot="{ id }" label="Local checkout" :description="CHECKOUT_DESCRIPTION" stacked>
      <div class="flex w-full gap-2">
        <UInput
          :id="id"
          v-model="checkout"
          class="min-w-0 flex-1"
          :ui="{ base: 'font-mono' }"
          placeholder="/Users/you/code/project"
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          @change="commitCheckout"
        />
        <UButton label="Choose folder…" variant="soft" @click="chooseCheckout(repo)" />
      </div>
    </SettingsRow>

    <SettingsRow label="Provider" description="Where links lead, and how the checkout command works.">
      <SegmentedControl
        :model-value="providerModeOf(repo)"
        :items="providerOptions"
        :aria-label="`Provider for ${repo}`"
        @update:model-value="setProviderMode(repo, $event)"
      />
    </SettingsRow>
  </SettingsSection>
</template>
