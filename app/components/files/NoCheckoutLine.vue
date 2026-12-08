<script setup lang="ts">
defineProps<{ repo: string }>()

const message = 'No local checkout set for this repo.'
const { chooseCheckout } = useChooseCheckout()
</script>

<template>
  <p class="flex min-h-5 items-center gap-1.5 text-sm text-muted">
    <span class="truncate" :title="message">{{ message }}</span>
    <UButton
      label="Set local checkout…"
      variant="link"
      color="neutral"
      class="shrink-0 p-0"
      @click="chooseCheckout(repo)"
    />
  </p>
</template>
