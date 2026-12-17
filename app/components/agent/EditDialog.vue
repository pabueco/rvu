<script setup lang="ts">
import { PR_VARIABLES } from '@core/actions/env'
import { validateAgent, type Agent } from '@core/agents/agent'
import { AGENT_VARIABLES, FORK_VARIABLES, TERMINAL_START_VARIABLES } from '@core/agents/variables'
import { AGENT_PRESETS } from '~/lib/agentPresets'
import { insertAtCursor } from '~/lib/insertAtCursor'

// Makes or changes an agent. Saving writes the list at once, like the action editor does.
const { agentEdit } = useAppDialogs()
const { agents, setAgents } = usePreferences()
const attempt = useAttempt()

type CommandField = 'start' | 'continue' | 'fork' | 'terminalStart' | 'terminalContinue'
type Textarea = { textareaRef: HTMLTextAreaElement | null }

const name = ref('')
const commands = reactive<Record<CommandField, string>>({
  start: '',
  continue: '',
  fork: '',
  terminalStart: '',
  terminalContinue: '',
})
/** The example the fields were last filled from, by name. */
const presetName = ref<string>()
const saving = ref(false)
const inputs: Partial<Record<CommandField, Textarea | null>> = {}
/** A function ref, since a `:ref` inside `v-for` collects an array. */
const keepInput = (field: CommandField) => (input: unknown) => {
  inputs[field] = input as Textarea | null
}

const runVariables = [...AGENT_VARIABLES, ...PR_VARIABLES]
const forkVariables = [...FORK_VARIABLES, ...PR_VARIABLES]
const terminalStartVariables = [...TERMINAL_START_VARIABLES, ...PR_VARIABLES]

interface Field {
  key: CommandField
  label: string
  help: string
  variables: readonly { name: string; description: string }[]
  /** How the variables are filled in, when not on every run. */
  filledIn: string | undefined
  rows: number
  maxrows: number
}

interface FieldGroup {
  title: string
  fields: Field[]
}

/** The commands' fields: how an agent runs in the background, and how it runs in a terminal. */
const groups: FieldGroup[] = [
  {
    title: 'In the background',
    fields: [
      {
        key: 'start',
        label: 'Start',
        help: 'Starts a conversation, with the prompt on stdin. Runs with your shell in rvu’s worktree for the PR, or in your own checkout for your PRs.',
        variables: runVariables,
        filledIn: undefined,
        rows: 3,
        maxrows: 10,
      },
      {
        key: 'continue',
        label: 'Follow up · optional',
        help: 'Sends the next message. Without it, each message starts a new session with the conversation so far in its prompt.',
        variables: runVariables,
        filledIn: undefined,
        rows: 3,
        maxrows: 10,
      },
      {
        key: 'fork',
        label: 'Fork · optional',
        help: 'Asks about an item of a report, in a copy of the session that made the report. Without it, a new session starts with the item’s text.',
        variables: forkVariables,
        filledIn: undefined,
        rows: 3,
        maxrows: 10,
      },
    ],
  },
  {
    title: 'In a terminal',
    fields: [
      {
        key: 'terminalStart',
        label: 'Start · optional',
        help: 'Starts a conversation you can talk in. The prompt comes as $RVU_PROMPT.',
        variables: terminalStartVariables,
        filledIn: undefined,
        rows: 2,
        maxrows: 6,
      },
      {
        key: 'terminalContinue',
        label: 'Continue · optional',
        help: 'Continues the conversation, for Copy session command and Continue in terminal.',
        variables: AGENT_VARIABLES,
        filledIn: 'Filled in as text when you copy a session’s command',
        rows: 2,
        maxrows: 6,
      },
    ],
  },
]

const editing = computed(() => agentEdit.value?.agent != null)

const open = computed({
  get: () => agentEdit.value !== null,
  set: value => {
    if (!value) agentEdit.value = null
  },
})

watch(
  agentEdit,
  edit => {
    if (!edit) return
    name.value = edit.agent?.name ?? ''
    commands.start = edit.agent?.startCommand ?? ''
    commands.continue = edit.agent?.continueCommand ?? ''
    commands.fork = edit.agent?.forkCommand ?? ''
    commands.terminalStart = edit.agent?.terminalStartCommand ?? ''
    commands.terminalContinue = edit.agent?.terminalContinueCommand ?? ''
    presetName.value = undefined
  },
  { immediate: true },
)

const presetItems = AGENT_PRESETS.map(preset => ({
  value: preset.name,
  label: preset.name,
  description: preset.description,
}))

/** Adding replaces what was typed, since the examples sit above the fields. Editing only fills what's empty. */
function applyPreset(picked: string) {
  const preset = AGENT_PRESETS.find(candidate => candidate.name === picked)
  if (!preset) return
  presetName.value = preset.name

  const example: Record<CommandField, string> = {
    start: preset.agent.startCommand,
    continue: preset.agent.continueCommand ?? '',
    fork: preset.agent.forkCommand ?? '',
    terminalStart: preset.agent.terminalStartCommand ?? '',
    terminalContinue: preset.agent.terminalContinueCommand ?? '',
  }
  if (!editing.value) name.value = preset.agent.name
  for (const key of Object.keys(example) as CommandField[]) {
    if (!editing.value || !commands[key].trim()) commands[key] = example[key]
  }
}

function insertVariable(field: CommandField, variable: string) {
  const area = inputs[field]?.textareaRef ?? null
  const inserted = insertAtCursor(area, commands[field], variable)
  commands[field] = inserted.value
  void nextTick(() => {
    area?.focus()
    area?.setSelectionRange(inserted.cursor, inserted.cursor)
  })
}

/** An empty optional command is none. */
const optional = (command: string) => (command.trim() ? command : null)

const draft = computed<Agent>(() => ({
  id: agentEdit.value?.agent?.id ?? '',
  name: name.value.trim(),
  startCommand: commands.start,
  continueCommand: optional(commands.continue),
  forkCommand: optional(commands.fork),
  terminalStartCommand: optional(commands.terminalStart),
  terminalContinueCommand: optional(commands.terminalContinue),
}))

const problem = computed(() => validateAgent(draft.value))

async function save() {
  if (problem.value || saving.value) return
  saving.value = true
  const agent: Agent = { ...draft.value, id: draft.value.id || crypto.randomUUID() }
  const list = editing.value
    ? agents.value.map(existing => (existing.id === agent.id ? agent : existing))
    : [...agents.value, agent]

  if (await attempt(() => setAgents(list))) agentEdit.value = null
  saving.value = false
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="editing ? 'Edit agent' : 'Add agent'"
    description="Commands rvu runs to start a conversation and to continue it."
    :ui="{ content: 'max-w-xl' }"
  >
    <template #body>
      <form class="space-y-4" @submit.prevent="save">
        <USelectMenu
          :model-value="presetName"
          :items="presetItems"
          value-key="value"
          :placeholder="editing ? 'Fill empty fields from an example…' : 'Start from an example'"
          :search-input="false"
          class="w-full"
          @update:model-value="applyPreset"
        />

        <UFormField label="Name">
          <UInput v-model="name" class="w-full" placeholder="Claude Code · Opus" autofocus />
        </UFormField>

        <fieldset v-for="group in groups" :key="group.title" class="space-y-4">
          <legend class="mb-2 text-sm font-medium text-highlighted">
            {{ group.title }}
          </legend>
          <UFormField v-for="field in group.fields" :key="field.key" :label="field.label" :help="field.help">
            <template #hint>
              <ActionsVariablesPopover
                :variables="field.variables"
                :filled-in="field.filledIn"
                @insert="insertVariable(field.key, $event)"
              />
            </template>
            <UTextarea
              :ref="keepInput(field.key)"
              v-model="commands[field.key]"
              class="w-full"
              :ui="{ base: 'font-mono text-xs' }"
              :rows="field.rows"
              autoresize
              :maxrows="field.maxrows"
              autocapitalize="off"
              autocomplete="off"
              spellcheck="false"
            />
          </UFormField>
        </fieldset>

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
