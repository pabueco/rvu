<script setup lang="ts">
import { reviewStateBadge } from '~/lib/badges'

const props = defineProps<{ state: string }>()

const verdict = computed(() => reviewStateBadge(props.state))
</script>

<template>
  <UBadge variant="soft" :color="verdict.color" :icon="verdict.icon" :label="verdict.label" class="shrink-0" />
</template>
