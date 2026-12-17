<script setup lang="ts">
import type { ThreadView } from '@core/domain/threadView'
import { hasUploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/compose/attachments'
import { quoteBlock } from '@core/compose/editing'
import { canReplyIn, canResolve } from '@core/domain/types'
import { canBeEmpty } from '@core/drafts/drafts'
import { pendingFileComments } from '@core/views/fileComments'
import { threadEditorContext } from './threadEditorContext'
import { useReplyActions } from './useReplyActions'

const props = defineProps<{
  view: ThreadView
  /** Next to the thread rather than below it. */
  side?: boolean
  /**
   * In a file's diff, among other threads: one line until used, with its tools under the
   * text and one send button. It can't move, and doesn't fetch the PR on its own, which every
   * thread on the file would do at once. The thread's actions are in its card's header.
   */
  inDiff?: boolean
}>()
const { snapshots } = useWorkspace()
const { setReplyPlacement } = usePreferences()
const { panelOfThread } = useAgentQuestions()
const { drafts, updateText, flushText, replaceInDraft, unqueueThreadDraft, setResolveOnSend, discard } = useDrafts()
const commands = usePrCommands()

const key = computed(() => props.view.thread.key)
const draft = computed(() => drafts.value.get(key.value) ?? null)
// What's typed during a send would be lost, or left on screen but not in the draft.
const sending = computed(() => draft.value?.status === 'sending')

// The box is rebuilt per thread, so this picks up the saved draft. One being sent already shows in the thread.
const body = ref(sending.value ? '' : (draft.value?.body ?? ''))
const editor = ref<{ focus(): void; appendBlock(text: string): void } | null>(null)

const editorContext = computed(() => threadEditorContext(props.view))
const canReply = computed(() => canReplyIn(props.view.thread))
const hasText = computed(() => body.value.trim().length > 0)
const uploading = computed(() => hasUploadPlaceholder(body.value))

const review = computed(() => draft.value?.review ?? null)
/** Comments already in the user's pending review, which go out with the review written here. */
const pendingComments = computed(() => {
  const snapshot = snapshots.value.get(props.view.pr.key)
  return review.value && snapshot ? pendingFileComments(snapshot) : []
})

const { canReview, canSend, isQueued, joinsReview, primary, secondary } = useReplyActions(() => props.view, {
  ready: () =>
    (hasText.value || canBeEmpty({ review: review.value }, pendingComments.value.length)) && !uploading.value,
})

// Starting a pending review on GitHub doesn't change the PR, so syncing doesn't notice
// it. Writing a review sends it along, and a reply on code can only join it.
const reviewMatters = computed(
  () => !props.inDiff && (review.value !== null || (props.view.thread.kind === 'code' && canReview.value)),
)
watch(
  reviewMatters,
  matters => {
    if (matters) void commands.refreshPr(props.view.pr.key)
  },
  { immediate: true },
)

const resolvable = computed(() => canResolve(props.view.thread))
// While it's being sent, what goes out can't change, so the send menu drops its resolve toggle and Discard.
const menuResolveOnSend = computed(() =>
  resolvable.value && !sending.value ? (draft.value?.resolveOnSend ?? false) : null,
)
const canDiscard = computed(() => draft.value !== null && !sending.value)

/** What Mark done ran into. */
const actionError = ref<string | null>(null)
const error = computed(() => actionError.value ?? draft.value?.error ?? null)

// A review chosen before the PR closed stays visible, so it's clear what sending does.
const reviewable = computed(() => props.view.thread.kind === 'main' && (canReview.value || review.value !== null))

const placeholder = computed(() => {
  // So a box that ignores typing doesn't look broken.
  if (sending.value) return review.value ? 'Sending your review…' : 'Sending your reply…'
  if (review.value === 'approve' || (review.value && pendingComments.value.length)) return 'Optional comment…'
  if (review.value) return 'Write your review…'
  return undefined
})

const replyHint = computed(() => {
  if (props.view.thread.kind === 'review_summary') return 'Posts to the main conversation.'
  if (joinsReview.value)
    return 'Your review is pending, so GitHub adds replies on code to it. Submit it from the main thread.'
  return null
})

// The editor owns the text while it's open. Async draft updates can carry an older body,
// and taking it would undo typing. Only a send that finished elsewhere, like the push
// prompt, empties the editor here too.
watch(draft, (current, previous) => {
  if (!current && previous) body.value = ''
})

// Sent, it shows in the thread at once. If it fails, the text comes back to fix or send again.
watch(
  () => draft.value?.status,
  (status, previous) => {
    if (status === 'sending') body.value = ''
    else if (status === 'failed' && previous === 'sending') body.value = draft.value?.body ?? ''
  },
)

// Emptied for a send, the box leaves the draft alone.
watch(body, value => {
  if (sending.value || value === (draft.value?.body ?? '')) return
  updateText(props.view, value)
})

onBeforeUnmount(() => void flushText(key.value))

/** Beside the thread's agent panel, the reply stays below the thread wherever it's set to go. */
const canMove = computed(() => panelOfThread(key.value) === null)

/** In the diff, the editor shows while it's used or holds a draft, and is one line otherwise. */
const box = ref<HTMLElement | null>(null)
const { composing, onFocusIn, onFocusOut, onEscape } = useComposing(box)
const editorShown = computed(() => !props.inDiff || composing.value || hasText.value || draft.value !== null)

async function startComposing() {
  composing.value = true
  await nextTick()
  editor.value?.focus()
}

const { focusRequest, quoteRequest, appendRequest } = useThreadNavigation()
// The reply shortcut is for the thread open in Conversation, not the many boxes in a diff.
watch(focusRequest, () => {
  if (!props.inDiff) editor.value?.focus()
})
watch(quoteRequest, request => {
  if (request?.threadKey === key.value) editor.value?.appendBlock(quoteBlock(request.text))
})
// Taken here, so the text goes in through the editor. In a diff, the box opens for it first.
watch(appendRequest, async request => {
  if (request?.threadKey !== key.value || !canReply.value) return

  appendRequest.value = null
  if (props.inDiff) composing.value = true
  await nextTick()
  editor.value?.appendBlock(request.text)
})
</script>

<template>
  <!-- `data-composer` tells the diff that focus here is someone writing. -->
  <footer
    ref="box"
    class="flex flex-col gap-2 border-default p-3"
    :class="side ? 'h-full border-l' : 'border-t'"
    :data-composer="inDiff || undefined"
    @focusin="inDiff && onFocusIn()"
    @focusout="inDiff && onFocusOut($event)"
    @keydown.esc="inDiff && onEscape()"
  >
    <UInput
      v-if="canReply && !editorShown"
      model-value=""
      readonly
      placeholder="Reply…"
      aria-label="Reply"
      class="w-full"
      @focus="startComposing"
    />
    <template v-else-if="canReply">
      <EditorReplyEditor
        ref="editor"
        v-model="body"
        :context="editorContext"
        :placeholder="placeholder"
        :fill="side"
        :compact="inDiff"
        :read-only="sending"
        :class="{ 'flex-1 min-h-0': side }"
        :replace-detached="(placeholder, insert) => replaceInDraft(key, placeholder, insert)"
        @submit="primary.run()"
        @submit-alternative="secondary?.run()"
      >
        <template v-if="reviewable" #intent>
          <DetailReviewIntent :view="view" :review="review" :pending-comments="pendingComments" :disabled="sending" />
        </template>

        <template v-if="inDiff" #actions>
          <DetailSendButton
            :primary="primary"
            :secondary="secondary"
            :resolve-on-send="menuResolveOnSend"
            :disabled="!canSend"
            :can-discard="canDiscard"
            @update:resolve-on-send="setResolveOnSend(view, $event)"
            @discard="discard(key)"
          />
        </template>

        <template v-else-if="canMove" #tools>
          <AppTooltip
            shortcut="toggleReplyPlacement"
            :text="side ? 'Move reply below the thread' : 'Move reply to the right'"
          >
            <UButton
              :icon="side ? 'i-lucide-panel-bottom' : 'i-lucide-panel-right'"
              variant="ghost"
              color="neutral"
              :aria-label="side ? 'Move reply below the thread' : 'Move reply to the right'"
              size="sm"
              @click="setReplyPlacement(side ? 'bottom' : 'right')"
            />
          </AppTooltip>
        </template>
      </EditorReplyEditor>

      <p v-if="replyHint" class="text-sm text-muted">
        {{ replyHint }}
      </p>

      <p v-if="uploading" class="text-sm text-muted" role="status">
        {{ UPLOAD_PENDING_MESSAGE }}
      </p>

      <p v-if="isQueued" class="flex items-center gap-1.5 text-sm text-draft" role="status">
        <UIcon name="i-lucide-clock" class="size-3.5" />
        Sends after the next push to #{{ view.pr.number }}.
        <!-- Stays a plain button: a link UButton brings its own color, weight and underline, not its sentence's. -->
        <button type="button" class="underline hover:text-default" @click="unqueueThreadDraft(view)">Don’t wait</button>
      </p>
    </template>

    <p v-if="error" class="text-sm text-error select-text" role="alert">
      {{ error }}
    </p>

    <div v-if="!inDiff" class="flex flex-wrap items-center gap-2">
      <template v-if="canReply">
        <AppTooltip shortcut="send" :text="primary.tooltip">
          <UButton :label="primary.label" :disabled="!canSend" @click="primary.run()" />
        </AppTooltip>
        <AppTooltip v-if="secondary" shortcut="sendAlternative" :text="secondary.tooltip">
          <UButton :label="secondary.label" variant="soft" :disabled="!canSend" @click="secondary.run()" />
        </AppTooltip>

        <UCheckbox
          v-if="resolvable"
          :model-value="draft?.resolveOnSend ?? false"
          label="Resolve when sent"
          :disabled="sending"
          @update:model-value="setResolveOnSend(view, $event === true)"
        />
      </template>

      <span class="flex-1" />
      <UButton
        v-if="draft && canReply"
        label="Discard"
        variant="ghost"
        color="neutral"
        :disabled="sending"
        @click="discard(key)"
      />
      <DetailThreadActions :view="view" @error="actionError = $event" />
    </div>
  </footer>
</template>
