<script setup lang="ts">
import type { ActivityCategory } from '@core/views/activityLines'
import { ACTIVITY_CATEGORIES } from '~/lib/badges'

// What happened: comments, reviews, pushes and so on, any of them, or everything when none is picked.
const { activityCategories, setActivityCategories } = usePreferences()

const items = Object.entries(ACTIVITY_CATEGORIES).map(([value, { icon, label }]) => ({ value, icon, label }))
const isCategory = (value: string): value is ActivityCategory => Object.hasOwn(ACTIVITY_CATEGORIES, value)
const pick = (values: string[]) => void setActivityCategories(values.filter(isCategory))
</script>

<template>
  <USelectMenu
    :model-value="activityCategories"
    :items="items"
    value-key="value"
    multiple
    :search-input="false"
    placeholder="Everything"
    icon="i-lucide-list-filter"
    variant="ghost"
    :ui="{ base: 'text-muted', placeholder: 'text-muted', content: 'min-w-60' }"
    aria-label="What"
    @update:model-value="pick"
  />
</template>
