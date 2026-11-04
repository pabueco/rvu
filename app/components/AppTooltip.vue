<script setup lang="ts">
import { findShortcut, type EditorShortcutId, type ShortcutId } from '~/shortcuts'

const props = defineProps<{
  /** Defaults to the shortcut's label. No text and no shortcut shows nothing. */
  text?: string
  shortcut?: ShortcutId | EditorShortcutId
  side?: 'top' | 'right' | 'bottom' | 'left'
}>()

const entry = computed(() => props.shortcut ? findShortcut(props.shortcut) : null)
const label = computed(() => props.text ?? entry.value?.label)
</script>

<template>
  <!-- Keyboard focus only, so a closing menu or dialog handing focus back doesn't open it. -->
  <UTooltip :disabled="!label" :content="side ? { side } : undefined" ignore-non-keyboard-focus>
    <slot />
    <template #content>
      <span>{{ label }}</span>
      <ShortcutKeys v-if="entry" :keys="entry.keys" size="sm" class="ms-1 shrink-0" />
    </template>
  </UTooltip>
</template>
