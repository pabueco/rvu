<script setup lang="ts">
import { validateAction, type ActionMode, type CommandAction } from '@core/actions/action'
import { PR_VARIABLES } from '@core/actions/env'
import { ACTION_MODES } from '~/lib/actionModes'
import { ACTION_PRESETS } from '~/lib/actionPresets'
import { errorText } from '~/lib/errorText'
import { insertAtCursor } from '~/lib/insertAtCursor'

// Makes or changes an action. Saving writes the list at once, like the PR links do.
const { actionEdit } = useAppDialogs()
const { actions, setActions } = usePreferences()
const { repos } = useWorkspace()
const toast = useToast()

const name = ref('')
const command = ref('')
const mode = ref<ActionMode>('background')
/** Kept as it was, since this editor doesn't change it. */
const checksOutPr = ref(false)
/** Empty means every repo. */
const scope = ref<string[]>([])
/** The example the fields were last filled from, by name. */
const presetName = ref<string>()
const saving = ref(false)
const commandInput = ref<{ textareaRef: HTMLTextAreaElement | null } | null>(null)

const editing = computed(() => actionEdit.value?.action != null)

const open = computed({
  get: () => actionEdit.value !== null,
  set: value => {
    if (!value) actionEdit.value = null
  },
})

watch(
  actionEdit,
  edit => {
    if (!edit) return
    name.value = edit.action?.name ?? ''
    // Until prompts can be edited, only a command's fields are shown.
    command.value = edit.action?.does === 'command' ? edit.action.command : ''
    mode.value = edit.action?.mode ?? 'background'
    checksOutPr.value = edit.action?.checksOutPr ?? false
    scope.value = [...(edit.action?.repos ?? [])]
    presetName.value = undefined
  },
  { immediate: true },
)

const modeItems = (['background', 'terminal'] as const).map(value => ({
  value,
  label: ACTION_MODES[value].menuLabel,
  description: ACTION_MODES[value].description,
}))

const presetItems = ACTION_PRESETS.map(preset => ({
  value: preset.name,
  label: preset.name,
  description: preset.description,
  icon: ACTION_MODES[preset.mode].icon,
}))

/** Replaces what was typed: the examples sit above the fields, so they're picked before typing. */
function applyPreset(picked: string) {
  const preset = ACTION_PRESETS.find(candidate => candidate.name === picked)
  if (!preset) return
  presetName.value = preset.name
  name.value = preset.name
  command.value = preset.command
  mode.value = preset.mode
}

/** Repos that are gone stay listed while the action still names them, so saving doesn't drop them unseen. */
const repoItems = computed(() => [...new Set([...repos.value, ...scope.value])].sort())

/** Puts the variable at the cursor. */
function insertVariable(variable: string) {
  const area = commandInput.value?.textareaRef ?? null
  const inserted = insertAtCursor(area, command.value, variable)
  command.value = inserted.value
  void nextTick(() => {
    area?.focus()
    area?.setSelectionRange(inserted.cursor, inserted.cursor)
  })
}

function actionToSave(id: string): CommandAction {
  return {
    id,
    name: name.value.trim(),
    does: 'command',
    command: command.value,
    mode: mode.value,
    checksOutPr: checksOutPr.value,
    repos: scope.value.length ? [...scope.value] : null,
  }
}

const problem = computed(() => validateAction(actionToSave('')))

async function save() {
  if (problem.value || saving.value) return
  saving.value = true
  const id = actionEdit.value?.action?.id ?? crypto.randomUUID()
  const action = actionToSave(id)
  try {
    await setActions(
      editing.value
        ? actions.value.map(existing => (existing.id === id ? action : existing))
        : [...actions.value, action],
    )
    actionEdit.value = null
  } catch (e) {
    toast.add({ title: errorText(e), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="editing ? 'Edit action' : 'Add action'"
    description="A command to run on a PR, from its header."
    :ui="{ content: 'max-w-xl' }"
  >
    <template #body>
      <form class="space-y-4" @submit.prevent="save">
        <USelectMenu
          v-if="!editing"
          :model-value="presetName"
          :items="presetItems"
          value-key="value"
          placeholder="Start from an example"
          :search-input="false"
          class="w-full"
          @update:model-value="applyPreset"
        />

        <UFormField label="Name">
          <UInput v-model="name" class="w-full" placeholder="Run tests" autofocus />
        </UFormField>

        <UFormField label="Command">
          <template #hint>
            <ActionsVariablesPopover :variables="PR_VARIABLES" @insert="insertVariable" />
          </template>
          <UTextarea
            ref="commandInput"
            v-model="command"
            class="w-full"
            :ui="{ base: 'font-mono text-xs' }"
            :rows="3"
            autoresize
            :maxrows="10"
            placeholder='gh pr checkout "$RVU_PR_NUMBER" &amp;&amp; pnpm test'
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
          />
          <template #help>
            Runs with your shell where the PR is checked out, or else in the repo’s checkout, with your terminal’s
            environment. Aliases aren’t loaded; use <code class="font-mono">zsh -ic '…'</code> if you need them.
          </template>
        </UFormField>

        <UFormField label="Mode">
          <URadioGroup v-model="mode" :items="modeItems" />
        </UFormField>

        <UFormField label="Repos">
          <USelectMenu
            v-model="scope"
            :items="repoItems"
            multiple
            placeholder="All repos"
            :search-input="false"
            class="w-full"
          />
        </UFormField>

        <div class="flex items-center justify-between gap-3">
          <p class="text-sm text-muted" role="status">
            {{ problem ?? '' }}
          </p>
          <UButton type="submit" :label="editing ? 'Save' : 'Add'" :loading="saving" :disabled="problem !== null" />
        </div>
      </form>
    </template>
  </UModal>
</template>
