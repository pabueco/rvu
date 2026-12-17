<script setup lang="ts">
import type { CommandVariable } from '@core/agents/variables'
import { insertAtCursor } from '~/lib/insertAtCursor'

/** A form's field for a command, with the variables it can use. Picking one puts it at the cursor. */
defineProps<{
  label: string
  variables: readonly CommandVariable[]
  /** When the variables get their values, if not on every run. */
  filledIn?: string
  rows: number
  maxrows: number
  placeholder?: string
  /** The slot of the same name is for help with markup in it. */
  help?: string
}>()
const command = defineModel<string>({ required: true })

const input = useTemplateRef<{ textareaRef: HTMLTextAreaElement | null }>('input')

function insertVariable(variable: string) {
  const area = input.value?.textareaRef ?? null
  const inserted = insertAtCursor(area, command.value, variable)
  command.value = inserted.value
  void nextTick(() => {
    area?.focus()
    area?.setSelectionRange(inserted.cursor, inserted.cursor)
  })
}
</script>

<template>
  <UFormField :label="label" :help="help">
    <template #hint>
      <VariablesPopover :variables="variables" :filled-in="filledIn" @insert="insertVariable" />
    </template>
    <UTextarea
      ref="input"
      v-model="command"
      class="w-full"
      :ui="{ base: 'font-mono text-xs' }"
      :rows="rows"
      autoresize
      :maxrows="maxrows"
      :placeholder="placeholder"
      autocapitalize="off"
      autocomplete="off"
      spellcheck="false"
    />
    <template v-if="$slots.help" #help>
      <slot name="help" />
    </template>
  </UFormField>
</template>
