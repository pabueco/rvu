<script setup lang="ts">
import type { ThreadView } from '@core/domain/threadView'
import { HostError } from '@core/sync/interfaces'

const props = defineProps<{ view: ThreadView }>()
const { sendReply, setResolved, markDone, clearOverride } = useWorkspace()

const body = ref('')
const busy = ref<'send' | 'resolve' | 'done' | null>(null)
const error = ref<string | null>(null)

const canReply = computed(() =>
  props.view.thread.can.reply && props.view.thread.kind !== 'review_request')
const canSend = computed(() => body.value.trim().length > 0 && !busy.value)
const replyHint = computed(() =>
  props.view.thread.kind === 'review_summary' ? 'Posts to the main conversation, quoting this review.' : null)

async function run(what: 'send' | 'resolve' | 'done', action: () => Promise<void>) {
  busy.value = what
  error.value = null
  try {
    await action()
  }
  catch (e) {
    // Whatever was typed stays in the box, so nothing is lost.
    error.value = e instanceof HostError && e.kind === 'network'
      ? 'Couldn’t reach GitHub, so nothing was changed. Try again when you’re back online.'
      : e instanceof Error ? e.message : String(e)
  }
  finally {
    busy.value = null
  }
}

const send = () => run('send', async () => {
  await sendReply(props.view, body.value)
  body.value = ''
})
const toggleResolved = () => run('resolve', () => setResolved(props.view, !props.view.thread.isResolved))
const toggleDone = () => run('done', () => props.view.overridden ? clearOverride(props.view) : markDone(props.view))
</script>

<template>
  <footer class="border-t border-default p-3 space-y-2">
    <template v-if="canReply">
      <UTextarea
        v-model="body"
        class="w-full"
        :rows="3"
        autoresize
        :maxrows="12"
        placeholder="Write a reply…"
        aria-label="Reply"
      />
      <p v-if="replyHint" class="text-xs text-muted">
        {{ replyHint }}
      </p>
    </template>

    <p v-if="error" class="text-xs text-error select-text" role="alert">
      {{ error }}
    </p>

    <div class="flex items-center gap-2">
      <UButton
        v-if="canReply"
        label="Send now"
        size="sm"
        :loading="busy === 'send'"
        :disabled="!canSend"
        @click="send"
      />
      <span class="flex-1" />
      <UButton
        v-if="view.thread.can.resolve || view.thread.can.unresolve"
        :label="view.thread.isResolved ? 'Unresolve' : 'Resolve'"
        size="sm"
        variant="outline"
        color="neutral"
        :loading="busy === 'resolve'"
        @click="toggleResolved"
      />
      <UButton
        :label="view.overridden ? 'Undo done' : 'Mark done'"
        size="sm"
        variant="ghost"
        color="neutral"
        :loading="busy === 'done'"
        @click="toggleDone"
      />
    </div>
  </footer>
</template>
