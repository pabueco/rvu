<script setup lang="ts">
import { EDITOR_PRESETS, EDITOR_VARIABLES, type EditorId } from '@core/domain/editor'
import { whenPicked } from '~/whenPicked'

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
</script>

<template>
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
      <UButton label="Open" variant="outline" color="neutral" @click="openEditor({ folder: sampleCheckout.folder })" />
    </SettingsRow>
  </SettingsSection>
</template>
