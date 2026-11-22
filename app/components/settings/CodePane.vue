<script setup lang="ts">
import type { ChangedWords, ChangeMarkers, DiffLayout } from '~/codeDisplay'
import { useEditedText } from './editedText'
import { whenPicked } from './options'

const { codeDisplay, setCodeDisplay } = useCodeDisplay()

const layoutOptions: { label: string, value: DiffLayout }[] = [
  { label: 'Auto', value: 'auto' },
  { label: 'Side by side', value: 'split' },
  { label: 'Stacked', value: 'stacked' },
]
const markerOptions: { label: string, value: ChangeMarkers }[] = [
  { label: 'Bars', value: 'bars' },
  { label: '+ and −', value: 'classic' },
  { label: 'Nothing', value: 'none' },
]
const changedWordsOptions: { label: string, value: ChangedWords }[] = [
  { label: 'Words', value: 'word-alt' },
  { label: 'Characters', value: 'char' },
  { label: 'Off', value: 'none' },
]
const pickLayout = whenPicked(layoutOptions, layout => setCodeDisplay({ layout }))
const pickMarkers = whenPicked(markerOptions, markers => setCodeDisplay({ markers }))
const pickChangedWords = whenPicked(changedWordsOptions, changedWords => setCodeDisplay({ changedWords }))

const { text: font, commit: commitFont } = useEditedText(() => codeDisplay.value.font, text => setCodeDisplay({ font: text.trim() }))
const { text: features, commit: commitFeatures } = useEditedText(() => codeDisplay.value.fontFeatures, text => setCodeDisplay({ fontFeatures: text.trim() }))
</script>

<template>
  <SettingsSection label="Diffs">
    <SettingsRow label="Layout" description="Auto shows side by side when there’s room, and stacked when the diff is narrow.">
      <UTabs
        :model-value="codeDisplay.layout"
        :items="layoutOptions"
        :content="false"
        variant="pill"
        color="neutral"
        size="xs"
        :ui="{ list: 'w-auto' }"
        aria-label="Diff layout"
        @update:model-value="pickLayout"
      />
    </SettingsRow>
    <SettingsRow label="Mark changed lines with">
      <UTabs
        :model-value="codeDisplay.markers"
        :items="markerOptions"
        :content="false"
        variant="pill"
        color="neutral"
        size="xs"
        :ui="{ list: 'w-auto' }"
        aria-label="Mark changed lines with"
        @update:model-value="pickMarkers"
      />
    </SettingsRow>
    <SettingsRow label="Highlight changes within a line">
      <UTabs
        :model-value="codeDisplay.changedWords"
        :items="changedWordsOptions"
        :content="false"
        variant="pill"
        color="neutral"
        size="xs"
        :ui="{ list: 'w-auto' }"
        aria-label="Highlight changes within a line"
        @update:model-value="pickChangedWords"
      />
    </SettingsRow>
    <SettingsRow v-slot="{ id }" label="Color changed lines">
      <USwitch :id="id" :model-value="codeDisplay.backgrounds" @update:model-value="setCodeDisplay({ backgrounds: $event })" />
    </SettingsRow>
    <SettingsRow v-slot="{ id }" label="Line numbers">
      <USwitch :id="id" :model-value="codeDisplay.lineNumbers" @update:model-value="setCodeDisplay({ lineNumbers: $event })" />
    </SettingsRow>
    <SettingsRow v-slot="{ id }" label="Wrap long lines" description="Otherwise they scroll sideways.">
      <USwitch :id="id" :model-value="codeDisplay.wrap" @update:model-value="setCodeDisplay({ wrap: $event })" />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Font">
    <SettingsRow
      v-slot="{ id }"
      label="Code font"
      description="For code everywhere: diffs, comments, descriptions, the editor and run output. A CSS font list, such as “JetBrains Mono”, monospace."
      stacked
    >
      <UInput
        :id="id"
        v-model="font"
        class="w-full"
        :ui="{ base: 'font-mono' }"
        placeholder="The system’s monospace font"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        @change="commitFont"
      />
    </SettingsRow>
    <SettingsRow
      v-slot="{ id }"
      label="Font features"
      description="OpenType features of the code font, as CSS font-feature-settings. For example, “calt” 0 turns ligatures off."
      stacked
    >
      <UInput
        :id="id"
        v-model="features"
        class="w-full"
        :ui="{ base: 'font-mono' }"
        placeholder="normal"
        autocapitalize="off"
        autocomplete="off"
        spellcheck="false"
        @change="commitFeatures"
      />
      <p
        class="rounded-md border border-default px-2.5 py-2 font-mono text-sm"
        :style="{ fontFamily: font.trim() || undefined, fontFeatureSettings: features.trim() || undefined }"
      >
        const ok = (a, b) => a !== b &amp;&amp; a &lt;= b // 0O 1lI
      </p>
    </SettingsRow>
  </SettingsSection>
</template>
