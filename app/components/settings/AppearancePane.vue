<script setup lang="ts">
import type { PrListDensity } from '~/composables/usePreferences'
import { CONTENT_MAX_WIDTH, CONTENT_TEXT_SIZE, IMAGE_MAX_WIDTH, UI_ZOOM } from '~/lib/displaySize'

const {
  uiZoom,
  setUiZoom,
  contentTextSize,
  setContentTextSize,
  contentMaxWidth,
  setContentMaxWidth,
  imageMaxWidth,
  setImageMaxWidth,
  prListDensity,
  setPrListDensity,
  showAvatars,
  setShowAvatars,
} = usePreferences()

const densityOptions: { label: string; value: PrListDensity; description: string; lines: number }[] = [
  { label: 'Default', value: 'default', description: 'Title, then its status', lines: 2 },
  { label: 'Compact', value: 'compact', description: 'One line each', lines: 1 },
]
</script>

<template>
  <SettingsThemePicker />

  <SettingsSection label="Size">
    <SettingsRow v-slot="{ id }" label="UI zoom" description="The whole window.">
      <SettingsSizeInput :id="id" :model-value="uiZoom" :range="UI_ZOOM" unit="%" @update:model-value="setUiZoom" />
    </SettingsRow>

    <SettingsRow
      v-slot="{ id }"
      label="Thread text size"
      description="Comments, code and the editor. The rest of the app stays the same."
    >
      <SettingsSizeInput
        :id="id"
        :model-value="contentTextSize"
        :range="CONTENT_TEXT_SIZE"
        unit="px"
        @update:model-value="setContentTextSize"
      />
    </SettingsRow>

    <SettingsRow
      v-slot="{ id }"
      label="Content max width"
      description="The widest a thread's messages and the reply box get. Images stay within it too."
    >
      <SettingsSizeInput
        :id="id"
        :model-value="contentMaxWidth"
        :range="CONTENT_MAX_WIDTH"
        unit="px"
        @update:model-value="setContentMaxWidth"
      />
    </SettingsRow>

    <SettingsRow
      v-slot="{ id }"
      label="Image max width"
      description="The widest an image in a comment gets. Click one to see it full size."
    >
      <SettingsSizeInput
        :id="id"
        :model-value="imageMaxWidth"
        :range="IMAGE_MAX_WIDTH"
        unit="px"
        @update:model-value="setImageMaxWidth"
      />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="PR list">
    <SettingsRow stacked>
      <SettingsPictureChoice
        :model-value="prListDensity"
        :items="densityOptions"
        :columns="2"
        aria-label="PR list density"
        @update:model-value="setPrListDensity"
      >
        <template #picture="{ item }">
          <!-- A sketch of the list: a glyph and a title, with the status line in the default. -->
          <span class="block h-16 space-y-1.5 rounded border border-default bg-muted p-2" aria-hidden="true">
            <span v-for="row in 4 / item.lines" :key="row" class="block space-y-1">
              <span class="flex items-center gap-1">
                <span class="size-2 shrink-0 rounded-full ring-1 ring-success" />
                <span class="h-1.5 rounded-full bg-accented" :class="row % 2 ? 'w-3/4' : 'w-3/5'" />
              </span>
              <span v-if="item.lines === 2" class="ms-3 block h-1 w-1/2 rounded-full bg-elevated" />
            </span>
          </span>
        </template>
      </SettingsPictureChoice>
    </SettingsRow>

    <SettingsTitleFormatRow />
  </SettingsSection>

  <SettingsSection label="Threads">
    <SettingsRow
      v-slot="{ id }"
      label="Show profile pictures"
      description="Loaded from GitHub. Without them, each person gets their initial."
    >
      <USwitch :id="id" :model-value="showAvatars" @update:model-value="setShowAvatars" />
    </SettingsRow>
  </SettingsSection>
</template>
