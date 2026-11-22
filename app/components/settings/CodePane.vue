<script setup lang="ts">
import { ligaturesOn, withLigatures, type ChangedWords, type ChangeMarkers, type DiffLayout } from '~/codeDisplay'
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

const ligatures = computed(() => ligaturesOn(codeDisplay.value.fontFeatures))
const setLigatures = (on: boolean) => setCodeDisplay({ fontFeatures: withLigatures(codeDisplay.value.fontFeatures, on) })

/** A small real diff, so the preview is drawn by the same renderer with the settings above. */
const SAMPLE_PATCH = `diff --git a/src/retry.ts b/src/retry.ts
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -1,7 +1,7 @@
 export function retry<T>(task: () => T | null, attempts = 3): T | null {
-  for (let i = 0; i < attempts; i++) {
+  for (let i = 0; i <= attempts; i++) {
     const result = task()
-    if (result != null) return result
+    if (result !== null) return result // null means this try failed, so the loop goes on to the next one
   }
   return null
 }
`
</script>

<template>
  <!--
    The preview stays in sight while the options change: beside them when the pane is wide,
    pinned above them when it isn't. A flex column, not a one-column grid, so it can stick
    for the whole pane.
  -->
  <div class="flex flex-col gap-5 @3xl:grid @3xl:grid-cols-2 @3xl:items-start">
    <figure class="sticky top-0 z-10 overflow-hidden rounded-md border border-default bg-default @3xl:col-start-2 @3xl:row-start-1" aria-label="Preview">
      <CodeDiff :patch="SAMPLE_PATCH" />
    </figure>
    <div class="min-w-0 space-y-5 @3xl:col-start-1 @3xl:row-start-1">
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
        <SettingsRow v-slot="{ id }" label="Ligatures" description="Joins pairs like != and => into one glyph, if the font has them.">
          <USwitch :id="id" :model-value="ligatures" @update:model-value="setLigatures" />
        </SettingsRow>
        <SettingsRow v-slot="{ id }" stacked>
          <UCollapsible :ui="{ content: 'space-y-2 pt-2' }">
            <UButton
              label="More font features"
              icon="i-lucide-chevron-right"
              size="xs"
              variant="ghost"
              color="neutral"
              class="group -ms-2"
              :ui="{ leadingIcon: 'transition-transform group-data-[state=open]:rotate-90' }"
            />
            <template #content>
              <UInput
                :id="id"
                v-model="features"
                class="w-full"
                :ui="{ base: 'font-mono' }"
                placeholder="normal"
                aria-label="Font features"
                autocapitalize="off"
                autocomplete="off"
                spellcheck="false"
                @change="commitFeatures"
              />
              <p class="text-xs text-muted">
                OpenType features of the code font, as CSS font-feature-settings, such as “ss01” for a stylistic set.
              </p>
            </template>
          </UCollapsible>
        </SettingsRow>
      </SettingsSection>
    </div>
  </div>
</template>
