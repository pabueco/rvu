<script setup lang="ts">
import type { PullRequest } from '@core/domain/types'
import type { CommentItem } from '@core/views/diffComments'

defineProps<{
  item: CommentItem
  /** Null in a stack's diff, which has no new comments. */
  pr: PullRequest | null
  hunks: string | null
  collapsed: boolean
  /** The viewer's reply is waiting in this thread. */
  hasDraft: boolean
  autofocus: boolean
}>()
/** `focus` is focus anywhere in it, `writing` focus in its reply box, which keeps it from folding. */
const emit = defineEmits<{
  hover: [on: boolean]
  focus: [on: boolean]
  writing: [on: boolean]
  toggle: []
  focused: []
}>()

const inComposer = (node: EventTarget | null) => node instanceof Element && node.closest('[data-composer]') !== null

function onFocusIn(event: FocusEvent) {
  emit('focus', true)
  if (inComposer(event.target)) emit('writing', true)
}

/** Leaving for something inside, such as the editor, is still being in it. */
function onFocusOut(event: FocusEvent) {
  const root = event.currentTarget as HTMLElement
  const next = event.relatedTarget
  if (!(next instanceof Node && root.contains(next))) emit('focus', false)
  if (!inComposer(next)) emit('writing', false)
}
</script>

<template>
  <!-- Hovering it, or writing in it, tints its lines. -->
  <div @mouseenter="emit('hover', true)" @mouseleave="emit('hover', false)" @focusin="onFocusIn" @focusout="onFocusOut">
    <FilesDiffThreadCard
      v-if="item.kind === 'thread'"
      :thread="item.thread"
      :collapsed="collapsed"
      :has-draft="hasDraft"
      @toggle="emit('toggle')"
    />
    <FilesDiffItemCard
      v-else-if="item.kind === 'agent'"
      :item="item.placed.item"
      :collapsed="collapsed"
      @toggle="emit('toggle')"
    />
    <FilesNewCommentBox
      v-else-if="pr"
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
