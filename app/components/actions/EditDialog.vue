<script setup lang="ts">
import { validateAction, type Action, type ActionMode } from '@core/actions/action'
import { ACTION_MODES } from '~/lib/actionModes'
import { ACTION_PRESETS } from '~/lib/actionPresets'
import { errorText } from '~/lib/errorText'

// Makes or changes an action. Saving writes the list at once, like the PR links do.
const { actionEdit } = useAppDialogs()
const { actions, setActions } = usePreferences()
const { repos } = useWorkspace()
const toast = useToast()

const name = ref('')
const command = ref('')
const mode = ref<ActionMode>('background')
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
    command.value = edit.action?.command ?? ''
    mode.value = edit.action?.mode ?? 'background'
    scope.value = [...(edit.action?.repos ?? [])]
    presetName.value = undefined
  },
  { immediate: true },
)

const modeItems = (['background', 'interactive'] as const).map(value => ({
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

/** Puts the variable at the cursor, quoted, so a value with spaces stays one word. */
function insertVariable(variable: string) {
  const text = `"$${variable}"`
  const area = commandInput.value?.textareaRef
  const start = area?.selectionStart ?? command.value.length
  const end = area?.selectionEnd ?? command.value.length
  command.value = command.value.slice(0, start) + text + command.value.slice(end)
  void nextTick(() => {
    area?.focus()
    area?.setSelectionRange(start + text.length, start + text.length)
  })
}

const problem = computed(() => validateAction({ name: name.value, command: command.value }))

async function save() {
  if (problem.value || saving.value) return
  saving.value = true
  const id = actionEdit.value?.action?.id ?? crypto.randomUUID()
  const action: Action = {
    id,
    name: name.value.trim(),
    command: command.value,
    mode: mode.value,
    repos: scope.value.length ? [...scope.value] : null,
  }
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
            <ActionsVariablesPopover @insert="insertVariable" />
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
