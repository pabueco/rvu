<script setup lang="ts">
import { validateAction, type Action, type ActionMode } from '@core/actions/action'
import { PR_VARIABLES } from '@core/actions/env'
import type { PullRequest } from '@core/domain/types'
import { errorText } from '~/errorText'

// Makes or changes an action. Saving writes the list at once, like the PR links do.
const { actionEdit } = useAppDialogs()
const { actions, setActions } = useActionRuns()
const { repos, currentPr, snapshots } = useWorkspace()
const toast = useToast()

const name = ref('')
const command = ref('')
const mode = ref<ActionMode>('background')
/** Empty means every repo. */
const scope = ref<string[]>([])
const saving = ref(false)
const commandInput = ref<{ textareaRef: HTMLTextAreaElement | null } | null>(null)

const editing = computed(() => actionEdit.value?.action != null)

const open = computed({
  get: () => actionEdit.value !== null,
  set: value => {
    if (!value) actionEdit.value = null
  },
})

watch(actionEdit, edit => {
  if (!edit) return
  name.value = edit.action?.name ?? ''
  command.value = edit.action?.command ?? ''
  mode.value = edit.action?.mode ?? 'background'
  scope.value = [...(edit.action?.repos ?? [])]
})

const modeItems: { label: string; value: ActionMode; description: string }[] = [
  { label: 'Background', value: 'background', description: 'Runs quietly, and tells you when it’s done' },
  { label: 'Interactive terminal', value: 'interactive', description: 'Opens a terminal you type into' },
]

/** Repos that are gone stay listed while the action still names them, so saving doesn't drop them unseen. */
const repoItems = computed(() => [...new Set([...repos.value, ...scope.value])].sort())

/** The open PR, or the newest one, so the values are real ones. */
const samplePr = computed<PullRequest | null>(() => {
  if (currentPr.value) return currentPr.value
  let newest: PullRequest | null = null
  for (const { pr } of snapshots.value.values()) {
    if (pr.status === 'open' && (!newest || pr.createdAt > newest.createdAt)) newest = pr
  }
  return newest
})

const variablesIntro = computed(() => {
  const shownFor = samplePr.value ? `, shown for #${samplePr.value.number}` : ''
  return `Set on every run${shownFor}. Click one to add it.`
})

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
        <UFormField label="Name">
          <UInput v-model="name" class="w-full" placeholder="Run tests" autofocus />
        </UFormField>

        <UFormField label="Command">
          <template #hint>
            <UPopover :content="{ align: 'end' }">
              <UButton icon="i-lucide-info" size="xs" variant="ghost" color="neutral" label="Variables" />
              <template #content>
                <div class="w-[30rem] max-w-[90vw] p-2 space-y-1">
                  <p class="px-1 text-xs text-muted">
                    {{ variablesIntro }}
                  </p>
                  <button
                    v-for="variable in PR_VARIABLES"
                    :key="variable.name"
                    type="button"
                    class="w-full grid grid-cols-[auto_1fr] gap-x-3 rounded px-1 py-1 text-left text-xs hover:bg-elevated"
                    @click="insertVariable(variable.name)"
                  >
                    <span class="font-mono text-highlighted">${{ variable.name }}</span>
                    <span
                      class="min-w-0 truncate text-right text-muted"
                      :title="samplePr ? variable.value(samplePr) : undefined"
                    >
                      {{ variable.description }}
                      <template v-if="samplePr">
                        · <span class="font-mono text-dimmed">{{ variable.value(samplePr) }}</span>
                      </template>
                    </span>
                  </button>
                </div>
              </template>
            </UPopover>
          </template>
          <UTextarea
            ref="commandInput"
            v-model="command"
            class="w-full"
            :ui="{ base: 'font-mono text-xs' }"
            :rows="3"
            autoresize
            :maxrows="10"
            placeholder='gh pr checkout "$CODECOMMS_PR_NUMBER" &amp;&amp; pnpm test'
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
