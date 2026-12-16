<script setup lang="ts">
import type { PullRequest } from '@core/domain/types'
import { actionIcon } from '~/lib/actionModes'

const props = defineProps<{ pr: PullRequest }>()

const { actionsOn, start } = usePrActions()
const { actions, checkouts } = usePreferences()
const { actionEdit, openSettings } = useAppDialogs()

const { chooseCheckout } = useChooseCheckout()
/** A closing menu hands focus back to its button, which would take it from a terminal just opened. */
let focusesTerminal = false
function onCloseAutoFocus(event: Event) {
  if (focusesTerminal) event.preventDefault()
  focusesTerminal = false
}

const forRepo = computed(() => actionsOn(props.pr))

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
          onSelect: () => void chooseCheckout(props.pr.repo),
        },
      ],
      manage,
    ]
  }
  return [
    forRepo.value.map(({ action, going, problem }) => ({
      label: action.name,
      icon: actionIcon(action),
      description: problem ?? undefined,
      disabled: problem !== null,
      running: going,
      onSelect: () => {
        focusesTerminal = action.mode === 'terminal'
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
</template>
