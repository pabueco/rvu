<script setup lang="ts">
const { addRepo } = useWorkspace()

const value = ref('')
const error = ref<string | null>(null)
const adding = ref(false)

async function submit() {
  if (!value.value.trim() || adding.value) return
  adding.value = true
  error.value = await addRepo(value.value)
  adding.value = false
  if (!error.value) value.value = ''
}
</script>

<template>
  <form class="space-y-1" @submit.prevent="submit">
    <UInput
      v-model="value"
      size="sm"
      class="w-full"
      placeholder="Add repo: owner/name"
      aria-label="Add a repo as owner/name"
      :loading="adding"
      autocapitalize="off"
      autocomplete="off"
      spellcheck="false"
    />
    <p v-if="error" class="text-xs text-error select-text">
      {{ error }}
    </p>
  </form>
</template>
