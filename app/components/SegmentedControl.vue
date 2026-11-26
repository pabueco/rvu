<script lang="ts">
import type { TabsProps } from '@nuxt/ui'
import type { ShortcutId } from '~/shortcuts'

export type Segment<T extends string> = {
  label: string
  value: T
  icon?: string
  disabled?: boolean
  tooltip?: string
  shortcut?: ShortcutId
}
</script>

<script setup lang="ts" generic="T extends string">
// The app's segmented control: parts on a grey track, the selected one raised.
const props = defineProps<{
  modelValue: T
  items: readonly Segment<T>[]
  size?: TabsProps['size']
  /** Stretches the segments over the whole width instead of fitting their labels. */
  full?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: T] }>()

defineSlots<{ trailing?: (props: { item: Segment<T> }) => unknown }>()

/** The tabs hand back a plain string, so it's matched against the items. */
function pick(value: string | number) {
  const item = props.items.find(i => i.value === value)
  if (item) emit('update:modelValue', item.value)
}
</script>

<template>
  <UTabs
    :model-value="modelValue"
    :items="[...items]"
    :content="false"
    variant="pill"
    color="neutral"
    :size="size"
    :ui="full ? undefined : { list: 'w-auto' }"
    @update:model-value="pick"
  >
    <template #default="{ item }">
      <AppTooltip :text="item.tooltip" :shortcut="item.shortcut">
        <span>{{ item.label }}</span>
      </AppTooltip>
    </template>
    <template v-if="$slots.trailing" #trailing="{ item }">
      <slot name="trailing" :item="item" />
    </template>
  </UTabs>
</template>
