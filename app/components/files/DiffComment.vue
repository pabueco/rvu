<script setup lang="ts">
import type { PullRequest } from '@core/domain/types'
import type { CommentItem } from '@core/views/diffComments'

defineProps<{
  item: CommentItem
  pr: PullRequest
  hunks: string | null
  collapsed: boolean
  /** The viewer's reply is waiting in this thread. */
  hasDraft: boolean
  autofocus: boolean
}>()
const emit = defineEmits<{ hover: [on: boolean]; focus: [on: boolean]; toggle: []; focused: [] }>()

/** Leaving for something inside, such as the editor, is still being in it. */
function onFocusOut(event: FocusEvent) {
  const root = event.currentTarget as HTMLElement
  if (!root.contains(event.relatedTarget as Node | null)) emit('focus', false)
}
</script>

<template>
  <!-- Hovering it, or writing in it, tints its lines. -->
  <div
    @mouseenter="emit('hover', true)"
    @mouseleave="emit('hover', false)"
    @focusin="emit('focus', true)"
    @focusout="onFocusOut"
  >
    <FilesDiffThreadCard
      v-if="item.kind === 'thread'"
      :thread="item.thread"
      :collapsed="collapsed"
      :has-draft="hasDraft"
      @toggle="emit('toggle')"
    />
    <FilesNewCommentBox
      v-else
      :draft="item.draft"
      :pr="pr"
      :hunks="hunks"
      :collapsed="collapsed"
      :autofocus="autofocus"
      @toggle="emit('toggle')"
      @focused="emit('focused')"
    />
  </div>
</template>
