<script setup lang="ts" generic="I extends { label: string; value: string }">
import type { RadioGroupItem } from '@nuxt/ui'

// A radio group of cards, each showing a small picture above its label.
const props = defineProps<{
  modelValue: I['value']
  items: readonly I[]
  columns: 2 | 3
}>()
const emit = defineEmits<{ 'update:modelValue': [value: I['value']] }>()

defineSlots<{ picture: (props: { item: I }) => unknown }>()

const radioItems = computed<RadioGroupItem[]>(() => [...props.items])

// Written out in full so Tailwind sees the classes.
const COLUMNS = { 2: 'grid-cols-2', 3: 'grid-cols-3' }

/** The radio group's slot hands back its own item type, so the original item is looked up again. */
function itemOf(radioItem: RadioGroupItem): I {
  const value = typeof radioItem === 'object' && radioItem !== null ? radioItem.value : undefined
  const item = props.items.find(i => i.value === value)
  if (!item) throw new Error('The radio group rendered an item that is not in the items')
  return item
}

/** The radio group hands back a plain value, so it's matched against the items. */
function pick(value: unknown) {
  const item = props.items.find(i => i.value === value)
  if (item) emit('update:modelValue', item.value)
}
</script>

<template>
  <URadioGroup
    :model-value="modelValue"
    :items="radioItems"
    variant="card"
    orientation="horizontal"
    indicator="hidden"
    :ui="{ fieldset: 'grid gap-2.5 ' + COLUMNS[columns], item: 'p-2', wrapper: 'items-stretch text-start' }"
    @update:model-value="pick"
  >
    <template #label="{ item }">
      <slot name="picture" :item="itemOf(item)" />
      <span class="mt-2 block text-sm text-highlighted">{{ item.label }}</span>
    </template>
  </URadioGroup>
</template>
