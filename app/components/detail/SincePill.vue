<script setup lang="ts">
// Offers the reference something came back since, while the PR shows All changes (spec §2).
const { pill, take } = useSincePill()
</script>

<template>
  <UButton v-if="pill" :color="pill.color" variant="soft" size="sm" class="rounded-full" @click="take">
    <template #leading>
      <span class="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />
    </template>
    {{ pill.label }}
  </UButton>
</template>
