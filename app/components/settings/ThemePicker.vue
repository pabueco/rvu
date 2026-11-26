<script setup lang="ts">
import type { Theme } from '~/composables/usePreferences'

const { theme, setTheme } = usePreferences()

type Look = 'light' | 'dark'
const themeOptions: { label: string; value: Theme; looks: Look[] }[] = [
  { label: 'System', value: 'system', looks: ['light', 'dark'] },
  { label: 'Light', value: 'light', looks: ['light'] },
  { label: 'Dark', value: 'dark', looks: ['dark'] },
]

/** Each picture is drawn in its own colors, whichever theme is showing. */
const LOOK_CLASSES: Record<Look, { window: string; sidebar: string; line: string }> = {
  light: { window: 'bg-white', sidebar: 'bg-zinc-100', line: 'bg-zinc-200' },
  dark: { window: 'bg-zinc-900', sidebar: 'bg-zinc-800', line: 'bg-zinc-700' },
}
</script>

<template>
  <SettingsSection label="Theme">
    <SettingsRow
      description="System follows macOS, including Auto. Diffs, the editor and the menu bar panel follow too."
      stacked
    >
      <SettingsPictureChoice
        :model-value="theme"
        :items="themeOptions"
        :columns="3"
        aria-label="Theme"
        @update:model-value="setTheme"
      >
        <template #picture="{ item }">
          <!-- A sketch of a window. System shows both, split on a slant. -->
          <span class="relative block h-16 overflow-hidden rounded border border-default" aria-hidden="true">
            <span
              v-for="(look, index) in item.looks"
              :key="look"
              class="absolute inset-0 grid grid-cols-[1.25rem_1fr]"
              :class="[
                LOOK_CLASSES[look].window,
                { '[clip-path:polygon(60%_0,100%_0,100%_100%,40%_100%)]': index > 0 },
              ]"
            >
              <span :class="LOOK_CLASSES[look].sidebar" />
              <span class="space-y-1.5 p-2">
                <span class="block h-1.5 w-2/5 rounded-full bg-blue-500" />
                <span
                  v-for="width in ['w-full', 'w-4/5', 'w-3/5']"
                  :key="width"
                  class="block h-1.5 rounded-full"
                  :class="[width, LOOK_CLASSES[look].line]"
                />
              </span>
            </span>
          </span>
        </template>
      </SettingsPictureChoice>
    </SettingsRow>
  </SettingsSection>
</template>
