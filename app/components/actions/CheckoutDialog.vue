<script setup lang="ts">
import type { Checkout } from '@core/actions/checkouts'
import { folderName } from '@core/domain/worktrees'
import type { CheckoutRequest } from '~/composables/useAppDialogs'
import { checkoutIcon } from '~/lib/actionModes'
import { keepMovedFocus } from '~/lib/keepMovedFocus'

// Asks how to check a PR out, for an action that can only start once it is.
const { checkoutRequest: request } = useAppDialogs()
const { checkoutsOn, checkOut } = usePrActions()

/** Still shown while the dialog animates closed, after the request is gone. */
const shown = shallowRef<CheckoutRequest | null>(null)
watch(
  request,
  value => {
    if (value) shown.value = value
  },
  { immediate: true },
)

const open = computed({
  get: () => request.value !== null,
  set: isOpen => {
    if (!isOpen) request.value = null
  },
})

const title = computed(() => `Check out #${shown.value?.pr.number} first`)
const description = computed(() => `“${shown.value?.action.name}” starts when that’s done.`)
const choices = computed(() => (shown.value ? checkoutsOn(shown.value.pr) : []))

function pick(checkout: Checkout) {
  const asked = request.value
  if (!asked) return

  request.value = null
  void checkOut(checkout, asked.pr, { action: asked.action, options: asked.options })
}
</script>

<template>
  <UModal v-model:open="open" :title="title" :description="description" :content="{ onCloseAutoFocus: keepMovedFocus }">
    <template #body>
      <ul class="space-y-1.5">
        <li v-for="choice in choices" :key="choice.action.id">
          <UButton
            :icon="checkoutIcon(choice)"
            :label="choice.action.name"
            size="lg"
            variant="soft"
            color="neutral"
            block
            class="justify-start"
            @click="pick(choice)"
          >
            <template v-if="choice.folder" #trailing>
              <span class="ms-auto min-w-0 truncate ps-4 font-mono text-xs font-normal text-muted">
                {{ folderName(choice.folder) }}
              </span>
            </template>
          </UButton>
        </li>
      </ul>
      <div class="mt-4 flex justify-end">
        <UButton label="Cancel" variant="ghost" color="neutral" @click="open = false" />
      </div>
    </template>
  </UModal>
</template>
