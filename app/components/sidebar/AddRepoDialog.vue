<script setup lang="ts">
const open = defineModel<boolean>('open', { required: true })
const { addRepo } = useWorkspace()

const value = ref('')
const error = ref<string | null>(null)
const adding = ref(false)

watch(open, isOpen => {
  if (!isOpen) return
  value.value = ''
  error.value = null
})

async function submit() {
  if (!value.value.trim() || adding.value) return
  adding.value = true
  error.value = await addRepo(value.value)
  adding.value = false
  if (!error.value) open.value = false
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Add repo"
    description="Shows all of the repo’s open PRs. A big repo takes a few minutes the first time."
  >
    <template #body>
      <form class="space-y-3" @submit.prevent="submit">
        <UFormField label="Repository" :error="error ?? undefined">
          <UInput
            v-model="value"
            class="w-full"
            placeholder="owner/name or a github.com link"
            autofocus
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
          />
        </UFormField>
        <div class="flex justify-end">
          <UButton type="submit" label="Add repo" :loading="adding" :disabled="!value.trim()" />
        </div>
      </form>
    </template>
  </UModal>
</template>
