<script setup lang="ts">
import type { ThreadView } from '@core/domain/threadView'
import { hasUploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/actions/attachments'
import { quoteBlock } from '@core/actions/editing'
import { canReplyIn, canToggleResolved } from '@core/domain/types'

const props = defineProps<{
  view: ThreadView
  /** Next to the thread rather than below it. */
  side?: boolean
}>()
const { setResolved, markDone, clearOverride, setReplyPlacement } = useWorkspace()
const {
  drafts, updateText, flushText, replaceInDraft, sendThreadDraft, queueThreadDraft, unqueueThreadDraft, setResolveOnSend, discard,
} = useDrafts()

const key = computed(() => props.view.thread.key)
const draft = computed(() => drafts.value.get(key.value) ?? null)

// The box is rebuilt per thread, so this picks up the saved draft.
const body = ref(draft.value?.body ?? '')
const busy = ref<'send' | 'queue' | 'resolve' | 'done' | null>(null)
const actionError = ref<string | null>(null)
const editor = ref<{ focus(): void, appendBlock(text: string): void } | null>(null)

const canReply = computed(() => canReplyIn(props.view.thread))
const hasText = computed(() => body.value.trim().length > 0)
const isQueued = computed(() => draft.value?.status === 'queued')
const uploading = computed(() => hasUploadPlaceholder(body.value))
const canSend = computed(() => hasText.value && !busy.value && !uploading.value)
const canToggle = computed(() => canToggleResolved(props.view.thread))
const resolvable = computed(() => canToggle.value && !props.view.thread.isResolved)
const error = computed(() => actionError.value ?? draft.value?.error ?? null)
const replyHint = computed(() =>
  props.view.thread.kind === 'review_summary' ? 'Posts to the main conversation.' : null)

// A send that finished elsewhere, like the push prompt, empties the editor here too.
watch(draft, (current, previous) => {
  if (!current && previous) body.value = ''
  else if (current && current.body !== body.value && !pendingEdit.value) body.value = current.body
})

const pendingEdit = ref(false)
watch(body, (value) => {
  if (value === (draft.value?.body ?? '')) return
  pendingEdit.value = true
  updateText(props.view, value)
  setTimeout(() => { pendingEdit.value = false }, 500)
})

onBeforeUnmount(() => void flushText(key.value))

async function run(what: NonNullable<typeof busy.value>, action: () => Promise<void>) {
  busy.value = what
  actionError.value = null
  try {
    await action()
  }
  catch (e) {
    actionError.value = e instanceof Error ? e.message : String(e)
  }
  finally {
    busy.value = null
  }
}

const send = () => {
  if (!canSend.value) return
  return run('send', async () => {
    await sendThreadDraft(props.view)
  })
}

const queue = () => {
  if (!canSend.value) return
  return run('queue', () => queueThreadDraft(props.view))
}

const toggleResolved = () => run('resolve', () => setResolved(props.view, !props.view.thread.isResolved))
const toggleDone = () => run('done', () => props.view.overridden ? clearOverride(props.view) : markDone(props.view))

const { focusRequest, quoteRequest } = useThreadNavigation()
watch(focusRequest, () => editor.value?.focus())
watch(quoteRequest, (request) => {
  if (request) editor.value?.appendBlock(quoteBlock(request.text))
})
</script>

<template>
  <footer class="flex flex-col gap-2 border-default p-3" :class="side ? 'h-full border-l' : 'border-t'">
    <template v-if="canReply">
      <EditorReplyEditor
        ref="editor"
        v-model="body"
        :view="view"
        :fill="side"
        :class="{ 'flex-1 min-h-0': side }"
        :replace-detached="(placeholder, insert) => replaceInDraft(view, placeholder, insert)"
        @submit="send"
        @submit-after-push="queue"
      >
        <template #tools>
          <AppTooltip shortcut="toggleReplyPlacement" :text="side ? 'Move reply below the thread' : 'Move reply to the right'">
            <UButton
              :icon="side ? 'i-lucide-panel-bottom' : 'i-lucide-panel-right'"
              size="xs"
              variant="ghost"
              color="neutral"
              :aria-label="side ? 'Move reply below the thread' : 'Move reply to the right'"
              @click="setReplyPlacement(side ? 'bottom' : 'right')"
            />
          </AppTooltip>
        </template>
      </EditorReplyEditor>
      <p v-if="replyHint" class="text-xs text-muted">
        {{ replyHint }}
      </p>
      <p v-if="uploading" class="text-xs text-muted" role="status">
        {{ UPLOAD_PENDING_MESSAGE }}
      </p>
      <p v-if="isQueued" class="flex items-center gap-1.5 text-xs text-primary" role="status">
        <UIcon name="i-lucide-clock" class="size-3.5" />
        Sends after the next push to #{{ view.pr.number }}.
        <button type="button" class="underline hover:text-default" @click="unqueueThreadDraft(view)">
          Don’t wait
        </button>
      </p>
    </template>

    <p v-if="error" class="text-xs text-error select-text" role="alert">
      {{ error }}
    </p>

    <div class="flex flex-wrap items-center gap-2">
      <template v-if="canReply">
        <AppTooltip shortcut="send" text="Send now">
          <UButton
            label="Send now"
            size="sm"
            :loading="busy === 'send'"
            :disabled="!canSend"
            @click="send"
          />
        </AppTooltip>
        <AppTooltip
          v-if="!isQueued"
          shortcut="sendAfterPush"
          text="Send after the next push. Use {commit} to link the new commit."
        >
          <UButton
            label="Send after push"
            size="sm"
            variant="soft"
            :loading="busy === 'queue'"
            :disabled="!canSend"
            @click="queue"
          />
        </AppTooltip>
        <UCheckbox
          v-if="resolvable"
          :model-value="draft?.resolveOnSend ?? false"
          label="Resolve when sent"
          size="sm"
          @update:model-value="setResolveOnSend(view, $event === true)"
        />
      </template>
      <span class="flex-1" />
      <UButton
        v-if="draft && canReply"
        label="Discard"
        size="sm"
        variant="ghost"
        color="neutral"
        @click="discard(key)"
      />
      <AppTooltip v-if="canToggle" shortcut="resolve">
        <UButton
          :label="view.thread.isResolved ? 'Unresolve' : 'Resolve'"
          size="sm"
          variant="outline"
          color="neutral"
          :loading="busy === 'resolve'"
          @click="toggleResolved"
        />
      </AppTooltip>
      <AppTooltip v-if="!view.thread.isResolved" shortcut="markDone">
        <UButton
          :label="view.overridden ? 'Undo done' : 'Mark done'"
          size="sm"
          variant="ghost"
          color="neutral"
          :loading="busy === 'done'"
          @click="toggleDone"
        />
      </AppTooltip>
    </div>
  </footer>
</template>
