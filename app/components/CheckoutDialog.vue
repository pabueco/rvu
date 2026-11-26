<script setup lang="ts">
import { CHECKOUT_DESCRIPTION } from '~/lib/checkout'

const props = defineProps<{ repo: string }>()
const open = defineModel<boolean>('open', { required: true })
const { setCheckout } = useWorkspace()
const { checkouts } = usePreferences()

const value = ref('')
watch(open, isOpen => {
  if (isOpen) value.value = checkouts.value[props.repo] ?? ''
})

async function save() {
  await setCheckout(props.repo, value.value.trim() || null)
  open.value = false
}
</script>

<template>
  <UModal v-model:open="open" :title="`Local checkout of ${repo}`" :description="CHECKOUT_DESCRIPTION">
    <template #body>
      <form class="space-y-3" @submit.prevent="save">
        <UInput
          v-model="value"
          class="w-full"
          placeholder="/Users/you/code/project"
          aria-label="Path to local checkout"
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
        />
        <div class="flex justify-end">
          <UButton type="submit" label="Save" />
        </div>
      </form>
    </template>
  </UModal>
</template>
