<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { resolvingLabel } from '@core/compose/reply'
import { shortcutKeys, type EditorShortcutId } from '~/shortcuts'

export interface SendAction {
  id: string
  label: string
  tooltip: string
  run: () => unknown
}

/**
 * One way to send on the button, the rest in its menu. `resolveOnSend` is null where
 * the thread can't be resolved, and otherwise the button says when sending resolves it.
 */
const props = defineProps<{
  primary: SendAction
  secondary: SendAction | null
  resolveOnSend: boolean | null
  busy: string | null
  disabled: boolean
  canDiscard: boolean
}>()
const emit = defineEmits<{ 'update:resolveOnSend': [on: boolean]; discard: [] }>()

const label = computed(() => (props.resolveOnSend ? resolvingLabel(props.primary.label) : props.primary.label))

const alternativeShortcut: EditorShortcutId = 'sendAlternative'

const menu = computed((): DropdownMenuItem[][] => {
  const { secondary, resolveOnSend, disabled } = props
  const ways = secondary
    ? [{ label: secondary.label, shortcut: alternativeShortcut, disabled, onSelect: secondary.run }]
    : []
  const resolve =
    resolveOnSend === null
      ? []
      : [
          {
            label: 'Resolve when sent',
            type: 'checkbox' as const,
            checked: resolveOnSend,
            onUpdateChecked: (on: boolean) => emit('update:resolveOnSend', on),
          },
        ]
  const discard = props.canDiscard ? [{ label: 'Discard draft', onSelect: () => emit('discard') }] : []
  return [ways, resolve, discard].filter(group => group.length)
})
</script>

<template>
  <UFieldGroup>
    <AppTooltip shortcut="send" :text="primary.tooltip">
      <UButton :label="label" :loading="busy === primary.id" :disabled="disabled" @click="primary.run()" />
    </AppTooltip>
    <UDropdownMenu v-if="menu.length" :items="menu" :content="{ align: 'end' }">
      <UButton icon="i-lucide-chevron-down" aria-label="More ways to send" :loading="busy === secondary?.id" />
      <template #item-trailing="{ item }">
        <ShortcutKeys v-if="item.shortcut" :keys="shortcutKeys(item.shortcut)" size="sm" />
      </template>
    </UDropdownMenu>
  </UFieldGroup>
</template>
