<script setup lang="ts">
import { PR_VARIABLES } from '@core/actions/env'
import { validateAgent, type Agent } from '@core/agents/agent'
import { AGENT_VARIABLES, TERMINAL_VARIABLES } from '@core/agents/variables'
import { AGENT_PRESETS } from '~/lib/agentPresets'
import { errorText } from '~/lib/errorText'
import { insertAtCursor } from '~/lib/insertAtCursor'

// Makes or changes an agent. Saving writes the list at once, like the action editor does.
const { agentEdit } = useAppDialogs()
const { agents, setAgents } = usePreferences()
const toast = useToast()

type CommandField = 'start' | 'continue' | 'terminal'
type Textarea = { textareaRef: HTMLTextAreaElement | null }

const name = ref('')
const commands = reactive<Record<CommandField, string>>({ start: '', continue: '', terminal: '' })
/** The example the fields were last filled from, by name. */
const presetName = ref<string>()
const saving = ref(false)
const inputs: Record<CommandField, Ref<Textarea | null>> = {
  start: ref(null),
  continue: ref(null),
  terminal: ref(null),
}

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
    commands.terminal = edit.agent?.terminalCommand ?? ''
    presetName.value = undefined
  },
  { immediate: true },
)

const presetItems = AGENT_PRESETS.map(preset => ({
  value: preset.name,
  label: preset.name,
  description: preset.description,
}))

/** Replaces what was typed: the examples sit above the fields, so they're picked before typing. */
function applyPreset(picked: string) {
  const preset = AGENT_PRESETS.find(candidate => candidate.name === picked)
  if (!preset) return
  presetName.value = preset.name
  name.value = preset.agent.name
  commands.start = preset.agent.startCommand
  commands.continue = preset.agent.continueCommand ?? ''
  commands.terminal = preset.agent.terminalCommand ?? ''
}

const runVariables = [...AGENT_VARIABLES, ...PR_VARIABLES]

function insertVariable(field: CommandField, variable: string) {
  const area = inputs[field].value?.textareaRef ?? null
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
  terminalCommand: optional(commands.terminal),
}))

const problem = computed(() => validateAgent(draft.value))

async function save() {
  if (problem.value || saving.value) return
  saving.value = true
  const agent: Agent = { ...draft.value, id: draft.value.id || crypto.randomUUID() }
  try {
    await setAgents(
      editing.value
        ? agents.value.map(existing => (existing.id === agent.id ? agent : existing))
        : [...agents.value, agent],
    )
    agentEdit.value = null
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
    :title="editing ? 'Edit agent' : 'Add agent'"
    description="Commands rvu runs to start a conversation and to continue it."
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
          <UInput v-model="name" class="w-full" placeholder="Claude Code · Opus" autofocus />
        </UFormField>

        <UFormField label="Start command">
          <template #hint>
            <ActionsVariablesPopover :variables="runVariables" @insert="insertVariable('start', $event)" />
          </template>
          <UTextarea
            :ref="inputs.start"
            v-model="commands.start"
            class="w-full"
            :ui="{ base: 'font-mono text-xs' }"
            :rows="3"
            autoresize
            :maxrows="10"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
          />
          <template #help>
            Starts a conversation, with the prompt on stdin. Runs with your shell in rvu’s worktree for the PR, or in
            your own checkout for your PRs.
          </template>
        </UFormField>

        <UFormField label="Continue command · optional">
          <template #hint>
            <ActionsVariablesPopover :variables="runVariables" @insert="insertVariable('continue', $event)" />
          </template>
          <UTextarea
            :ref="inputs.continue"
            v-model="commands.continue"
            class="w-full"
            :ui="{ base: 'font-mono text-xs' }"
            :rows="3"
            autoresize
            :maxrows="10"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
          />
          <template #help>
            Sends the next message. Without it, each message starts a new session with the conversation so far in its
            prompt.
          </template>
        </UFormField>

        <UFormField label="Terminal command · optional">
          <template #hint>
            <ActionsVariablesPopover
              :variables="TERMINAL_VARIABLES"
              filled-in="Filled in as text when you copy or continue a session"
              @insert="insertVariable('terminal', $event)"
            />
          </template>
          <UTextarea
            :ref="inputs.terminal"
            v-model="commands.terminal"
            class="w-full"
            :ui="{ base: 'font-mono text-xs' }"
            :rows="2"
            autoresize
            :maxrows="6"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
          />
          <template #help>
            Continues the conversation in a terminal, for Copy session command and Continue in terminal.
          </template>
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
