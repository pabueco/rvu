<script setup lang="ts">
import { findShortcut, type EditorShortcutId, type ShortcutId } from '~/lib/shortcuts'

type Id = ShortcutId | EditorShortcutId

const props = defineProps<{
  /** Defaults to the shortcut's label. No text and no shortcut shows nothing. */
  text?: string
  /** Several are listed under the text, one per line. */
  shortcut?: Id | Id[]
  side?: 'top' | 'right' | 'bottom' | 'left'
}>()

const entry = computed(() => (typeof props.shortcut === 'string' ? findShortcut(props.shortcut) : null))
const list = computed(() => (Array.isArray(props.shortcut) ? props.shortcut.map(findShortcut) : []))
const label = computed(() => props.text ?? entry.value?.label)
</script>

<template>
  <!-- Keyboard focus only, so a closing menu or dialog handing focus back doesn't open it. -->
  <UTooltip
    :disabled="!label && !list.length && !$slots.content"
    :content="side ? { side } : undefined"
    ignore-non-keyboard-focus
  >
    <slot />
    <template #content>
      <!-- Richer than text, such as a list with icons. -->
      <slot name="content">
        <div v-if="list.length" class="space-y-1">
          <p v-if="label" class="label">{{ label }}</p>
          <p v-for="item in list" :key="item.label" class="flex items-center justify-between gap-3">
            <span class="text-muted">{{ item.label }}</span>
            <ShortcutKeys :keys="item.keys" size="md" class="shrink-0" />
          </p>
        </div>
        <template v-else>
          <span class="label whitespace-pre-line">{{ label }}</span>
          <ShortcutKeys v-if="entry" :keys="entry.keys" size="md" class="ms-1 shrink-0" />
        </template>
      </slot>
    </template>
  </UTooltip>
</template>

<style scoped>
/*
 * WebKit rounds the system font's metrics, which leaves 14px text half a pixel low in
 * its line. Trimming the line to the caps and padding it back to its height centers them.
 */
.label {
  text-box: trim-both cap alphabetic;
  padding-block: calc((1lh - 1cap) / 2);
}
</style>
