<script setup lang="ts">
import { compileTitleFormat, DEFAULT_TITLE_FORMAT } from '@core/domain/prTitle'
import type { Theme } from '~/composables/useTheme'
import type { PrListDensity } from '~/composables/useWorkspace'
import { CONTENT_TEXT_SIZE, IMAGE_MAX_WIDTH, UI_ZOOM } from '~/displaySize'
import { useEditedText } from './editedText'
import { whenPicked } from '~/whenPicked'

const {
  uiZoom,
  setUiZoom,
  contentTextSize,
  setContentTextSize,
  imageMaxWidth,
  setImageMaxWidth,
  prListDensity,
  setPrListDensity,
  titleFormat,
  setTitleFormat,
  showAvatars,
  setShowAvatars,
  snapshots,
} = useWorkspace()
const { theme, setTheme } = useTheme()

type Look = 'light' | 'dark'
const themeOptions: { label: string; value: Theme; looks: Look[] }[] = [
  { label: 'System', value: 'system', looks: ['light', 'dark'] },
  { label: 'Light', value: 'light', looks: ['light'] },
  { label: 'Dark', value: 'dark', looks: ['dark'] },
]
const pickTheme = whenPicked(themeOptions, setTheme)

/** Each picture is drawn in its own colors, whichever theme is showing. */
const LOOK_CLASSES: Record<Look, { window: string; sidebar: string; line: string }> = {
  light: { window: 'bg-white', sidebar: 'bg-zinc-100', line: 'bg-zinc-200' },
  dark: { window: 'bg-zinc-900', sidebar: 'bg-zinc-800', line: 'bg-zinc-700' },
}

const densityOptions: { label: string; value: PrListDensity; description: string; lines: number }[] = [
  { label: 'Default', value: 'default', description: 'Title, then its status', lines: 2 },
  { label: 'Compact', value: 'compact', description: 'One line each', lines: 1 },
]
const pickDensity = whenPicked(densityOptions, setPrListDensity)

const isValidFormat = (text: string) => compileTitleFormat(text).ok
const { text: format, commit: commitFormat } = useEditedText(() => titleFormat.value, setTitleFormat, isValidFormat)
const compiled = computed(() => compileTitleFormat(format.value))

function resetFormat() {
  format.value = DEFAULT_TITLE_FORMAT
  commitFormat()
}

/** Your newest PR title, so the preview shows what the format does to real data. */
const sampleTitle = computed(() => {
  let newest: { number: number; title: string } | null = null
  for (const { pr } of snapshots.value.values()) {
    if (pr.status === 'open' && (!newest || pr.number > newest.number)) newest = pr
  }
  return newest?.title ?? 'fix(login): keep the session after a reload'
})

const preview = computed(() => {
  if (!compiled.value.ok) return null
  const parsed = compiled.value.parser(sampleTitle.value)
  return [
    { label: 'Type', value: parsed.type },
    { label: 'Scope', value: parsed.scope },
    { label: 'Description', value: parsed.description },
  ]
})
</script>

<template>
  <SettingsSection label="Theme">
    <SettingsRow
      description="System follows macOS, including Auto. Diffs, the editor and the menu bar panel follow too."
      stacked
    >
      <URadioGroup
        :model-value="theme"
        :items="themeOptions"
        variant="card"
        orientation="horizontal"
        indicator="hidden"
        aria-label="Theme"
        :ui="{ fieldset: 'grid grid-cols-3 gap-2.5', item: 'p-2', wrapper: 'items-stretch text-start' }"
        @update:model-value="pickTheme"
      >
        <template #label="{ item }">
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
          <span class="mt-2 block text-sm text-highlighted">{{ item.label }}</span>
        </template>
      </URadioGroup>
    </SettingsRow>
  </SettingsSection>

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
      <URadioGroup
        :model-value="prListDensity"
        :items="densityOptions"
        variant="card"
        orientation="horizontal"
        indicator="hidden"
        aria-label="PR list density"
        :ui="{ fieldset: 'grid grid-cols-2 gap-2.5', item: 'p-2', wrapper: 'items-stretch text-start' }"
        @update:model-value="pickDensity"
      >
        <template #label="{ item }">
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
          <span class="mt-2 block text-sm text-highlighted">{{ item.label }}</span>
        </template>
      </URadioGroup>
    </SettingsRow>
    <SettingsRow v-slot="{ id }" label="PR title format" stacked>
      <div class="flex gap-2">
        <UInput
          :id="id"
          v-model="format"
          class="flex-1"
          :ui="{ base: 'font-mono' }"
          :color="compiled.ok ? undefined : 'error'"
          :highlight="!compiled.ok"
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          @change="commitFormat"
        />
        <UButton
          label="Reset"
          variant="ghost"
          color="neutral"
          :disabled="format === DEFAULT_TITLE_FORMAT"
          @click="resetFormat"
        />
      </div>
      <p v-if="!compiled.ok" class="text-sm text-error">
        {{ compiled.error }}
      </p>
      <div v-else-if="preview" class="space-y-1.5">
        <p class="truncate text-xs text-dimmed" :title="sampleTitle">
          {{ sampleTitle }}
        </p>
        <dl class="flex flex-wrap gap-1.5 text-xs">
          <div v-for="part in preview" :key="part.label" class="flex min-w-0 gap-1.5 rounded bg-elevated px-1.5 py-0.5">
            <dt class="text-muted">
              {{ part.label }}
            </dt>
            <dd class="min-w-0 truncate text-highlighted">
              {{ part.value ?? '–' }}
            </dd>
          </div>
        </dl>
      </div>
      <p class="text-sm text-muted">
        Use &lt;type&gt;, &lt;scope&gt; and &lt;description&gt;. Square brackets mark an optional part. Titles that
        don’t match are shown in full.
      </p>
    </SettingsRow>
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
