<script setup lang="ts">
// Opens a document from a path typed or pasted, such as one an agent printed.
const open = defineModel<boolean>('open', { required: true })
const { openTypedPath } = useDocuments()

const typed = ref('')
const problem = ref<string | null>(null)
const opening = ref(false)

watch(open, isOpen => {
  if (!isOpen) return
  typed.value = ''
  problem.value = null
})

// A changed path may be the one that opens, so the old problem no longer applies.
watch(typed, () => (problem.value = null))

async function submit() {
  if (!typed.value.trim() || opening.value) return
  opening.value = true
  try {
    problem.value = await openTypedPath(typed.value)
    if (!problem.value) open.value = false
  } finally {
    opening.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" title="Open a document by path">
    <template #body>
      <form class="flex items-start gap-2" @submit.prevent="submit">
        <UFormField :error="problem ?? undefined" class="min-w-0 flex-1">
          <UInput
            v-model="typed"
            class="w-full font-mono"
            placeholder="~/dev/project/docs/plan.md"
            aria-label="Path"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            autofocus
          />
        </UFormField>
        <UButton type="submit" label="Open" :loading="opening" :disabled="!typed.trim()" />
      </form>
    </template>
  </UModal>
</template>
