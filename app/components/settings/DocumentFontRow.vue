<script setup lang="ts">
import type { Segment } from '~/components/SegmentedControl.vue'
import { fontKind, fontOfKind, type FontChoice, type FontKind } from '~/lib/documentReading'

// One of the app's fonts for a kind of document text, or a font by name, typed beside the choice.
defineProps<{ label: string; description?: string }>()
const font = defineModel<FontChoice>({ required: true })

const kindOptions: Segment<FontKind>[] = [
  { label: 'Sans', value: 'sans' },
  { label: 'Serif', value: 'serif' },
  { label: 'Mono', value: 'mono' },
  { label: 'Named', value: 'named', tooltip: 'A font installed on this Mac, by its name' },
]

const kind = computed(() => fontKind(font.value))
const pickKind = (picked: FontKind) => {
  font.value = fontOfKind(picked, font.value)
}

const { text: name, commit: commitName } = useEditedText(
  () => (typeof font.value === 'object' ? font.value.name : ''),
  text => {
    font.value = { name: text.trim() }
  },
)
</script>

<template>
  <SettingsRow v-slot="{ id }" :label="label" :description="description">
    <UInput
      v-if="kind === 'named'"
      :id="id"
      v-model="name"
      class="w-48"
      placeholder="Such as Iowan Old Style"
      autocapitalize="off"
      autocomplete="off"
      spellcheck="false"
      @change="commitName"
    />
    <SegmentedControl :model-value="kind" :items="kindOptions" :aria-label="label" @update:model-value="pickKind" />
  </SettingsRow>
</template>
