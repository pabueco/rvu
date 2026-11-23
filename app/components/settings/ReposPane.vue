<script setup lang="ts">
const { repos } = useWorkspace()
const { addRepoOpen } = useAppDialogs()
</script>

<template>
  <div class="flex justify-end">
    <UButton
      label="Add repo…"
      icon="i-lucide-plus"
      size="sm"
      variant="soft"
      color="neutral"
      @click="addRepoOpen = true"
    />
  </div>
  <SettingsRepoCard v-for="repo in repos" :key="repo" :repo="repo" />
  <p v-if="!repos.length" class="text-sm text-muted">No repos yet.</p>
</template>
