<script setup lang="ts">
import type { Segment } from '~/components/SegmentedControl.vue'
import { fontKind, type FontKind } from '~/lib/documentReading'

// The reader's Aa menu: the reading settings worth changing while reading. A font named in
// Settings is none of the three here, so none of them is picked then.
const { documentReading, setDocumentReading } = usePreferences()
const { openSettings } = useAppDialogs()

const open = ref(false)

const fontOptions: Segment<FontKind>[] = [
  { label: 'Sans', value: 'sans' },
  { label: 'Serif', value: 'serif' },
  { label: 'Mono', value: 'mono' },
]

const bodyKind = computed(() => fontKind(documentReading.value.bodyFont))

function pickFont(kind: FontKind) {
  if (kind !== 'named') void setDocumentReading({ bodyFont: kind })
}

function openDocumentSettings() {
  open.value = false
  openSettings('documents')
}
</script>

<template>
  <UPopover v-model:open="open" :content="{ align: 'end' }">
    <AppTooltip text="Reading settings">
      <UButton
        icon="i-lucide-a-large-small"
        variant="ghost"
        color="neutral"
        active-variant="soft"
        :active="open"
        aria-label="Reading settings"
      />
    </AppTooltip>

    <template #content>
      <div class="w-96 p-1">
        <SettingsRow label="Font">
          <SegmentedControl
            :model-value="bodyKind"
            :items="fontOptions"
            aria-label="Font"
            @update:model-value="pickFont"
          />
        </SettingsRow>
        <SettingsDocumentSizes />

        <USeparator class="my-1" />
        <UButton
          label="More in Settings"
          icon="i-lucide-settings"
          variant="ghost"
          color="neutral"
          block
          class="justify-start"
          @click="openDocumentSettings"
        />
      </div>
    </template>
  </UPopover>
</template>
