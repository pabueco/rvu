<script setup lang="ts">
import type { Checkout } from '@core/actions/checkouts'
import { folderName } from '@core/domain/worktrees'
import { checkoutIcon } from '~/lib/actionModes'
import { keepMovedFocus } from '~/lib/keepMovedFocus'

// Checks out the PR on screen, where the header shows its folder otherwise. A click uses the
// main checkout, and the chevron offers the other ways too.
const { currentPr } = useWorkspace()
const { checkoutsOn, checkOut } = usePrActions()

const choices = computed(() => (currentPr.value ? checkoutsOn(currentPr.value) : []))
const mainCheckout = computed(() => choices.value[0])

function pick(checkout: Checkout | undefined) {
  if (checkout && currentPr.value) void checkOut(checkout, currentPr.value)
}

const menu = computed(() => [
  choices.value.map(choice => ({
    label: choice.action.name,
    icon: checkoutIcon(choice),
    folder: choice.folder && folderName(choice.folder),
    onSelect: () => pick(choice),
  })),
])
</script>

<template>
  <UFieldGroup size="sm" class="shrink-0 font-sans">
    <UButton
      icon="i-lucide-folder"
      label="Check out"
      variant="soft"
      color="neutral"
      class="font-normal"
      @click="pick(mainCheckout)"
    />
    <UDropdownMenu
      :items="menu"
      :content="{ align: 'end', onCloseAutoFocus: keepMovedFocus }"
      :ui="{ content: 'max-w-80' }"
    >
      <UButton icon="i-lucide-chevron-down" variant="soft" color="neutral" aria-label="Ways to check out" />
      <template #item-trailing="{ item }">
        <span v-if="item.folder" class="ms-4 truncate font-mono text-xs text-muted">{{ item.folder }}</span>
      </template>
    </UDropdownMenu>
  </UFieldGroup>
</template>
