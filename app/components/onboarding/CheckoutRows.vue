<script setup lang="ts">
import { STEP_BADGES } from '~/lib/badges'

const props = defineProps<{ repos: string[] }>()
const { checkouts } = usePreferences()
const { chooseCheckout } = useChooseCheckout()

const rows = computed(() =>
  props.repos.map(repo => {
    const path = checkouts.value[repo] ?? null
    return { repo, path, badge: path ? STEP_BADGES.done : STEP_BADGES.later }
  }),
)
</script>

<template>
  <ul class="divide-y divide-default rounded-md border border-default">
    <li v-for="row in rows" :key="row.repo" class="row">
      <UIcon :name="row.badge.icon" class="size-4 shrink-0" :class="row.badge.text" />
      <span class="shrink-0 font-medium">{{ row.repo }}</span>
      <template v-if="row.path">
        <span class="min-w-0 flex-1 truncate text-right font-mono text-xs text-muted" :title="row.path">
          {{ row.path }}
        </span>
        <UButton label="Change" size="sm" variant="ghost" color="neutral" @click="chooseCheckout(row.repo)" />
      </template>
      <UButton
        v-else
        label="Choose folder…"
        size="sm"
        variant="soft"
        color="neutral"
        class="ms-auto"
        @click="chooseCheckout(row.repo)"
      />
    </li>
  </ul>
</template>

<style scoped>
/* Both states take the same height, so picking a folder doesn't shift the rows. */
.row {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  min-height: 2.75rem;
  padding: 0.375rem 0.5rem 0.375rem 0.75rem;
  font-size: 0.875rem;
}
</style>
