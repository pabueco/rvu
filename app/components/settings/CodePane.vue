<script setup lang="ts">
import { EDITOR_PRESETS, EDITOR_VARIABLES, type EditorId } from '@core/domain/editor'
import {
  codeThemes,
  ligaturesOn,
  withLigatures,
  type ChangedWords,
  type ColorScheme,
  type ChangeMarkers,
  type CommentPlacement,
  type DiffLayout,
} from '~/codeDisplay'
import { useEditedText } from './editedText'
import { whenPicked } from './options'

const { codeDisplay, setCodeDisplay } = useCodeDisplay()

/** Auto's tooltip says what it picks, which the other options say in their names. */
const layoutOptions: { label: string; value: DiffLayout; tooltip?: string }[] = [
  { label: 'Auto', value: 'auto', tooltip: 'Side by side when there’s room, stacked when the diff is narrow' },
  { label: 'Side by side', value: 'split' },
  { label: 'Stacked', value: 'stacked' },
]
const commentOptions: { label: string; value: CommentPlacement; tooltip?: string }[] = [
  { label: 'Auto', value: 'auto', tooltip: 'Beside the diff when there’s room, between the lines when it’s narrow' },
  { label: 'Beside', value: 'beside' },
  { label: 'Inline', value: 'inline' },
]
const markerOptions: { label: string; value: ChangeMarkers }[] = [
  { label: 'Bars', value: 'bars' },
  { label: '+ and −', value: 'classic' },
  { label: 'Nothing', value: 'none' },
]
const changedWordsOptions: { label: string; value: ChangedWords }[] = [
  { label: 'Words', value: 'word-alt' },
  { label: 'Characters', value: 'char' },
  { label: 'Off', value: 'none' },
]
/** Each look lists only its own themes, so code stays readable on that look's background. */
const themeOptionsFor = (scheme: ColorScheme) =>
  codeThemes(scheme).map(theme => ({ label: theme.label, value: theme.name }))
const lightThemeOptions = themeOptionsFor('light')
const darkThemeOptions = themeOptionsFor('dark')
const pickLightTheme = whenPicked(lightThemeOptions, lightTheme => setCodeDisplay({ lightTheme }))
const pickDarkTheme = whenPicked(darkThemeOptions, darkTheme => setCodeDisplay({ darkTheme }))
const pickLayout = whenPicked(layoutOptions, layout => setCodeDisplay({ layout }))
const pickComments = whenPicked(commentOptions, comments => setCodeDisplay({ comments }))
const pickMarkers = whenPicked(markerOptions, markers => setCodeDisplay({ markers }))
const pickChangedWords = whenPicked(changedWordsOptions, changedWords => setCodeDisplay({ changedWords }))

const { text: font, commit: commitFont } = useEditedText(
  () => codeDisplay.value.font,
  text => setCodeDisplay({ font: text.trim() }),
)
const { text: features, commit: commitFeatures } = useEditedText(
  () => codeDisplay.value.fontFeatures,
  text => setCodeDisplay({ fontFeatures: text.trim() }),
)

const ligatures = computed(() => ligaturesOn(codeDisplay.value.fontFeatures))
const setLigatures = (on: boolean) =>
  setCodeDisplay({ fontFeatures: withLigatures(codeDisplay.value.fontFeatures, on) })

const { setting: editor, setEditor, label: editorName, open: openEditor } = useEditor()
const { checkouts } = useWorkspace()

const editorOptions: { label: string; value: EditorId | 'custom' }[] = [
  ...EDITOR_PRESETS.map(preset => ({ label: preset.label, value: preset.id })),
  { label: 'Custom command', value: 'custom' },
]
const editorChoice = computed(() => (editor.value.kind === 'preset' ? editor.value.id : 'custom'))
const pickEditor = whenPicked(editorOptions, choice =>
  setEditor(
    choice === 'custom'
      ? { kind: 'custom', command: editor.value.kind === 'custom' ? editor.value.command : '' }
      : { kind: 'preset', id: choice },
  ),
)
const { text: editorCommand, commit: commitEditorCommand } = useEditedText(
  () => (editor.value.kind === 'custom' ? editor.value.command : ''),
  text => setEditor({ kind: 'custom', command: text.trim() }),
)

/** A checkout to try the editor on. */
const sampleCheckout = computed(() => {
  const [repo, folder] = Object.entries(checkouts.value)[0] ?? []
  return repo && folder ? { repo, folder } : null
})

/**
 * A small real diff, drawn by the same renderer with these settings. Its lines are short,
 * since the preview may only get half the pane.
 */
const SAMPLE_PATCH = `diff --git a/src/retry.ts b/src/retry.ts
--- a/src/retry.ts
+++ b/src/retry.ts
@@ -1,10 +1,12 @@
 import { sleep } from './time'
 async function retry(task, n) {
-  for (let i = 0; i < n; i++) {
+  for (let i = 0; i <= n; i++) {
     const result = await task()
-    if (result != null) {
+    if (result !== null) {
       return result
     }
+    // Back off a bit longer
+    await sleep(100 * 2 ** i)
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
    <figure class="sticky top-0 z-10 space-y-1.5 bg-default @3xl:col-start-2 @3xl:row-start-1">
      <!-- Labelled like the sections beside it. -->
      <figcaption class="px-0.5 text-xs font-medium text-muted">Preview</figcaption>
      <CodeDiff label="Sample diff" :patch="SAMPLE_PATCH" />
    </figure>
    <div class="min-w-0 space-y-5 @3xl:col-start-1 @3xl:row-start-1">
      <SettingsSection label="Theme">
        <SettingsRow v-slot="{ id }" label="Light theme">
          <USelectMenu
            :id="id"
            :model-value="codeDisplay.lightTheme"
            :items="lightThemeOptions"
            value-key="value"
            class="w-56"
            @update:model-value="pickLightTheme"
          />
        </SettingsRow>
        <SettingsRow v-slot="{ id }" label="Dark theme">
          <USelectMenu
            :id="id"
            :model-value="codeDisplay.darkTheme"
            :items="darkThemeOptions"
            value-key="value"
            class="w-56"
            @update:model-value="pickDarkTheme"
          />
        </SettingsRow>
        <SettingsRow
          v-slot="{ id }"
          label="Use the theme’s background"
          description="Otherwise code sits on the app’s background."
        >
          <USwitch
            :id="id"
            :model-value="codeDisplay.themeBackground"
            @update:model-value="setCodeDisplay({ themeBackground: $event })"
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection label="Layout">
        <SettingsRow label="Diff view">
          <UTabs
            :model-value="codeDisplay.layout"
            :items="layoutOptions"
            :content="false"
            variant="pill"
            color="neutral"
            :ui="{ list: 'w-auto' }"
            aria-label="Diff layout"
            @update:model-value="pickLayout"
          >
            <template #default="{ item }">
              <AppTooltip v-if="item.tooltip" :text="item.tooltip">
                <span>{{ item.label }}</span>
              </AppTooltip>
              <template v-else>{{ item.label }}</template>
            </template>
          </UTabs>
        </SettingsRow>
        <SettingsRow label="Comments view">
          <UTabs
            :model-value="codeDisplay.comments"
            :items="commentOptions"
            :content="false"
            variant="pill"
            color="neutral"
            :ui="{ list: 'w-auto' }"
            aria-label="Comments"
            @update:model-value="pickComments"
          >
            <template #default="{ item }">
              <AppTooltip v-if="item.tooltip" :text="item.tooltip">
                <span>{{ item.label }}</span>
              </AppTooltip>
              <template v-else>{{ item.label }}</template>
            </template>
          </UTabs>
        </SettingsRow>
        <SettingsRow v-slot="{ id }" label="Wrap long lines" description="Otherwise they scroll sideways.">
          <USwitch :id="id" :model-value="codeDisplay.wrap" @update:model-value="setCodeDisplay({ wrap: $event })" />
        </SettingsRow>
        <SettingsRow v-slot="{ id }" label="Line numbers">
          <USwitch
            :id="id"
            :model-value="codeDisplay.lineNumbers"
            @update:model-value="setCodeDisplay({ lineNumbers: $event })"
          />
        </SettingsRow>
      </SettingsSection>

      <SettingsSection label="Changes">
        <SettingsRow label="Mark changed lines with">
          <UTabs
            :model-value="codeDisplay.markers"
            :items="markerOptions"
            :content="false"
            variant="pill"
            color="neutral"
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
            :ui="{ list: 'w-auto' }"
            aria-label="Highlight changes within a line"
            @update:model-value="pickChangedWords"
          />
        </SettingsRow>
        <SettingsRow v-slot="{ id }" label="Color changed lines">
          <USwitch
            :id="id"
            :model-value="codeDisplay.backgrounds"
            @update:model-value="setCodeDisplay({ backgrounds: $event })"
          />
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
          label="Ligatures"
          description="Joins pairs like != and => into one glyph, if the font has them."
        >
          <USwitch :id="id" :model-value="ligatures" @update:model-value="setLigatures" />
        </SettingsRow>
        <SettingsRow v-slot="{ id }" stacked>
          <UCollapsible :ui="{ content: 'space-y-2 pt-2' }">
            <UButton
              label="More font features"
              icon="i-lucide-chevron-right"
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
              <p class="text-sm text-muted">
                OpenType features of the code font, as CSS font-feature-settings, such as “ss01” for a stylistic set.
              </p>
            </template>
          </UCollapsible>
        </SettingsRow>
      </SettingsSection>

      <SettingsSection label="Editor">
        <SettingsRow
          v-slot="{ id }"
          label="Open files and worktrees in"
          description="Where the PR is checked out, through the editor’s command."
        >
          <USelect
            :id="id"
            :model-value="editorChoice"
            :items="editorOptions"
            class="w-44"
            @update:model-value="pickEditor"
          />
        </SettingsRow>
        <SettingsRow v-if="editor.kind === 'custom'" v-slot="{ id }" label="Command" stacked>
          <UTextarea
            :id="id"
            v-model="editorCommand"
            class="w-full"
            :ui="{ base: 'font-mono text-xs' }"
            :rows="2"
            autoresize
            placeholder='subl "$CODECOMMS_FOLDER"'
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            @change="commitEditorCommand"
          />
          <p class="text-sm text-muted">
            Runs with your shell in the folder, with your terminal’s environment. Aliases aren’t loaded. It gets:
          </p>
          <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <template v-for="variable in EDITOR_VARIABLES" :key="variable.name">
              <dt class="font-mono text-highlighted">${{ variable.name }}</dt>
              <dd class="text-muted">
                {{ variable.description }}
              </dd>
            </template>
          </dl>
        </SettingsRow>
        <SettingsRow
          v-if="sampleCheckout"
          label="Try it"
          :description="`Opens the checkout of ${sampleCheckout.repo} in ${editorName}.`"
        >
          <UButton
            label="Open"
            variant="outline"
            color="neutral"
            @click="openEditor({ folder: sampleCheckout.folder })"
          />
        </SettingsRow>
      </SettingsSection>
    </div>
  </div>
</template>
