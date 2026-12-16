<script setup lang="ts">
import { isBackgroundPrompt, programOf, validateAction, type Action, type ActionMode } from '@core/actions/action'
import { INPUT_VARIABLES, PR_VARIABLES } from '@core/actions/env'
import { ACTION_MODES, actionIcon } from '~/lib/actionModes'
import { ACTION_PRESETS, type ActionPreset } from '~/lib/actionPresets'
import { insertAtCursor } from '~/lib/insertAtCursor'

// Makes or changes an action. Saving writes the list at once, like the PR links do.
const { actionEdit } = useAppDialogs()
const { actions, setActions, agents, defaultAgentId } = usePreferences()
const { repos } = useWorkspace()
const attempt = useAttempt()

/** The fields of both kinds, so switching between them keeps what was typed. */
interface ActionForm {
  /** Empty for a new action. */
  id: string
  name: string
  does: Action['does']
  prompt: string
  command: string
  /** How each kind runs, as a new one of it runs differently. */
  modes: Record<Action['does'], ActionMode>
  takesItems: boolean
  /** Null for the default agent. */
  agentId: string | null
  checksOutPr: boolean
  /** Empty means every repo. */
  repos: string[]
}

/** A new one each time, as the fields write into it. */
const emptyForm = (): ActionForm => ({
  id: '',
  name: '',
  does: 'prompt',
  prompt: '',
  command: '',
  modes: { prompt: 'terminal', command: 'background' },
  takesItems: false,
  agentId: null,
  checksOutPr: false,
  repos: [],
})

const form = ref(emptyForm())
/** The example the fields were last filled from, by name. */
const presetName = ref<string>()
const saving = ref(false)
const commandInput = ref<{ textareaRef: HTMLTextAreaElement | null } | null>(null)

/** The fields with the action's in them. What it doesn't have stays. */
const filledWith = (fields: ActionForm, { mode, ...action }: ActionPreset['action']): ActionForm => ({
  ...fields,
  ...action,
  modes: { ...fields.modes, [action.does]: mode },
})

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
    form.value = edit.action
      ? { ...filledWith(emptyForm(), edit.action), repos: [...(edit.action.repos ?? [])] }
      : emptyForm()
    presetName.value = undefined
  },
  { immediate: true },
)

const kindItems = [
  { value: 'prompt', label: 'Prompt' },
  { value: 'command', label: 'Command' },
]

const modeItems = (['terminal', 'background'] as const).map(value => ({
  value,
  label: ACTION_MODES[value].menuLabel,
  description: ACTION_MODES[value].description,
}))

const commandVariables = [...PR_VARIABLES, ...INPUT_VARIABLES]

const presetItems = ACTION_PRESETS.map(({ action, description }) => ({
  value: action.name,
  label: action.name,
  description,
  icon: actionIcon(action),
}))

/** Replaces what was typed: the examples sit above the fields, so they're picked before typing. */
function applyPreset(picked: string) {
  const preset = ACTION_PRESETS.find(({ action }) => action.name === picked)
  if (!preset) return
  presetName.value = picked
  form.value = filledWith(form.value, preset.action)
}

/** The select knows no null, so the default agent needs a value of its own. */
const DEFAULT_AGENT = 'default'

const agentItems = computed(() => [
  { value: DEFAULT_AGENT, label: 'Default agent' },
  ...agents.value.map(agent => ({ value: agent.id, label: agent.name })),
])

/** An agent that's deleted reads as the default one, which is what would run. */
const agentId = computed(() => agents.value.find(agent => agent.id === form.value.agentId)?.id ?? null)

const pickedAgentId = computed({
  get: () => agentId.value ?? DEFAULT_AGENT,
  set: value => {
    form.value.agentId = value === DEFAULT_AGENT ? null : value
  },
})

/** Repos that are gone stay listed while the action still names them, so saving doesn't drop them unseen. */
const repoItems = computed(() => [...new Set([...repos.value, ...form.value.repos])].sort())

/** Puts the variable at the cursor. */
function insertVariable(variable: string) {
  const area = commandInput.value?.textareaRef ?? null
  const inserted = insertAtCursor(area, form.value.command, variable)
  form.value.command = inserted.value
  void nextTick(() => {
    area?.focus()
    area?.setSelectionRange(inserted.cursor, inserted.cursor)
  })
}

/** The action as the fields have it, with only what its kind uses. */
const draft = computed<Action>(() => {
  const { id, name, does, prompt, command, modes, takesItems, checksOutPr, repos: scope } = form.value
  const mode = modes[does]
  const shared = { id, name: name.trim(), mode, repos: scope.length ? [...scope] : null }
  if (does === 'command') return { ...shared, does, command, checksOutPr }

  // In the background it only reads the PR.
  return {
    ...shared,
    does,
    prompt,
    takesItems,
    agentId: agentId.value,
    checksOutPr: mode === 'terminal' && checksOutPr,
  }
})

const problem = computed(() => validateAction(draft.value))

/** Why it can't be saved, or else why it won't run. */
const status = computed(() => {
  if (problem.value) return problem.value

  const program = programOf(draft.value, agents.value, defaultAgentId.value)
  return program.ok ? '' : program.problem
})

async function save() {
  if (problem.value || saving.value) return
  saving.value = true
  const action: Action = { ...draft.value, id: draft.value.id || crypto.randomUUID() }
  const list = editing.value
    ? actions.value.map(existing => (existing.id === action.id ? action : existing))
    : [...actions.value, action]

  if (await attempt(() => setActions(list))) actionEdit.value = null
  saving.value = false
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="editing ? 'Edit action' : 'Add action'"
    description="A prompt or a command to run on a PR, from its header."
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
          <UInput v-model="form.name" class="w-full" placeholder="Run tests" autofocus />
        </UFormField>

        <UFormField label="Does">
          <URadioGroup v-model="form.does" :items="kindItems" orientation="horizontal" :ui="{ fieldset: 'gap-x-4' }" />
        </UFormField>

        <template v-if="form.does === 'prompt'">
          <UFormField label="Prompt" help="The agent also gets the PR and your note.">
            <UTextarea v-model="form.prompt" class="w-full" :rows="3" autoresize :maxrows="10" />
          </UFormField>

          <UFormField v-if="agents.length > 1" label="Agent">
            <USelect v-model="pickedAgentId" :items="agentItems" class="w-full" />
          </UFormField>
        </template>

        <template v-else>
          <UFormField label="Command">
            <template #hint>
              <ActionsVariablesPopover :variables="commandVariables" @insert="insertVariable" />
            </template>
            <UTextarea
              ref="commandInput"
              v-model="form.command"
              class="w-full"
              :ui="{ base: 'font-mono text-xs' }"
              :rows="3"
              autoresize
              :maxrows="10"
              placeholder="CI=1 pnpm test"
              autocapitalize="off"
              autocomplete="off"
              spellcheck="false"
            />
            <template #help>
              Runs with your shell in the folder the PR is checked out in, with your terminal’s environment. Aliases
              aren’t loaded; use <code class="font-mono">zsh -ic '…'</code> if you need them.
            </template>
          </UFormField>
        </template>

        <UFormField label="Runs">
          <URadioGroup v-model="form.modes[form.does]" :items="modeItems" />
        </UFormField>

        <UFormField
          v-if="form.does === 'prompt'"
          label="Takes comments and items"
          description="Gets the ones ticked in the Run menu."
          orientation="horizontal"
        >
          <USwitch v-model="form.takesItems" />
        </UFormField>

        <UFormField
          v-if="!isBackgroundPrompt(draft)"
          label="Checks out the PR"
          description="Can start before the PR is checked out, because it does that itself."
          orientation="horizontal"
        >
          <USwitch v-model="form.checksOutPr" />
        </UFormField>

        <UFormField label="Repos">
          <USelectMenu
            v-model="form.repos"
            :items="repoItems"
            multiple
            placeholder="All repos"
            :search-input="false"
            class="w-full"
          />
        </UFormField>

        <div class="flex items-center justify-between gap-3">
          <p class="text-sm text-muted" role="status">
            {{ status }}
          </p>
          <UButton type="submit" :label="editing ? 'Save' : 'Add'" :loading="saving" :disabled="problem !== null" />
        </div>
      </form>
    </template>
  </UModal>
</template>
