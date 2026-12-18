<script setup lang="ts">
import { parseLogins } from '@core/compose/editing'
import { searchInputAttrs } from '~/lib/searchInput'

// Logins as tags, offering the ones seen in threads as you type. They're saved the way
// `parseLogins` writes them, so a leading `@` or a trailing `[bot]` doesn't matter.
const props = defineProps<{ modelValue: string[]; suggestions: string[]; placeholder: string }>()
const emit = defineEmits<{ 'update:modelValue': [logins: string[]] }>()

const set = (logins: string[]) => emit('update:modelValue', parseLogins(logins.join(' ')))
</script>

<template>
  <UInputMenu
    :model-value="modelValue"
    :items="suggestions"
    :placeholder="placeholder"
    v-bind="searchInputAttrs"
    multiple
    create-item
    class="w-full"
    @update:model-value="set"
    @create="(login: string) => set([...props.modelValue, login])"
  />
</template>
