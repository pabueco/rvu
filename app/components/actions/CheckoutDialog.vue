<script setup lang="ts">
import type { Checkout } from '@core/actions/checkouts'
import { folderName } from '@core/domain/worktrees'
import { checkoutIcon } from '~/lib/actionModes'
import type { Choice } from './choice'

// Asks how to check a PR out, for an action that can only start once it is.
const { checkoutRequest: request } = useAppDialogs()
const { checkoutsOn, checkOut } = usePrActions()
const shown = useShownRequest(request)

const open = computed({
  get: () => request.value !== null,
  set: isOpen => {
    if (!isOpen) request.value = null
  },
})

const title = computed(() => `Check out #${shown.value?.pr.number} first`)
const description = computed(() => `“${shown.value?.action.name}” starts when that’s done.`)

const choices = computed<Choice[]>(() =>
  (shown.value ? checkoutsOn(shown.value.pr) : []).map(checkout => ({
    key: checkout.action.id,
    label: checkout.action.name,
    icon: checkoutIcon(checkout),
    folder: checkout.folder === null ? undefined : folderName(checkout.folder),
    pick: () => pick(checkout),
  })),
)

function pick(checkout: Checkout) {
  const asked = request.value
  if (!asked) return

  request.value = null
  void checkOut(checkout, asked.pr, { action: asked.action, options: asked.options })
}
</script>

<template>
  <ActionsChoiceDialog v-model:open="open" :title="title" :description="description" :choices="choices" />
</template>
