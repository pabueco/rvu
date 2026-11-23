<script setup lang="ts">
import { actionsForRepo } from '@core/actions/action'
import { isRunning } from '@core/actions/run'
import type { PullRequest } from '@core/domain/types'

// The PR header's Run menu: the actions for this PR's repo.
const props = defineProps<{ pr: PullRequest }>()

const { actions, runs, start } = useActionRuns()
const { checkouts } = useWorkspace()
const { actionEdit, openSettings } = useAppDialogs()

const checkoutOpen = ref(false)
/** A closing menu hands focus back to its button, which would take it from a terminal just opened. */
let focusesTerminal = false
function onCloseAutoFocus(event: Event) {
  if (focusesTerminal) event.preventDefault()
  focusesTerminal = false
}

const forRepo = computed(() => actionsForRepo(actions.value, props.pr.repo))

const runningHere = computed(
  () => new Set(runs.value.filter(run => run.prKey === props.pr.key && isRunning(run)).map(run => run.actionId)),
)

const ICONS = { background: 'i-lucide-play', interactive: 'i-lucide-square-terminal' } as const

const items = computed(() => {
  if (!actions.value.length) {
    return [
      [
        {
          label: 'Create an action…',
          icon: 'i-lucide-plus',
          onSelect: () => {
            actionEdit.value = { action: null }
          },
        },
      ],
    ]
  }
  const manage = [{ label: 'Manage actions…', icon: 'i-lucide-settings', onSelect: () => openSettings('actions') }]
  if (!forRepo.value.length) {
    return [[{ label: `No actions for ${props.pr.repo}`, disabled: true }], manage]
  }
  if (!checkouts.value[props.pr.repo]) {
    return [
      [
        {
          label: `Set a checkout for ${props.pr.repo} to run actions`,
          icon: 'i-lucide-folder-git-2',
          onSelect: () => {
            checkoutOpen.value = true
          },
        },
      ],
      manage,
    ]
  }
  return [
    forRepo.value.map(action => ({
      label: action.name,
      icon: ICONS[action.mode],
      running: runningHere.value.has(action.id),
      onSelect: () => {
        focusesTerminal = action.mode === 'interactive'
        void start(action, props.pr)
      },
    })),
    manage,
  ]
})
</script>

<template>
  <UDropdownMenu :items="items" :content="{ align: 'end', onCloseAutoFocus }" :ui="{ content: 'max-w-80' }">
    <UButton
      icon="i-lucide-play"
      trailing-icon="i-lucide-chevron-down"
      variant="soft"
      color="neutral"
      label="Run"
      class="shrink-0"
    />
    <template #item-trailing="{ item }">
      <span v-if="'running' in item && item.running" class="ms-4 text-xs text-muted">running…</span>
    </template>
  </UDropdownMenu>
  <SidebarCheckoutDialog v-model:open="checkoutOpen" :repo="pr.repo" />
</template>
