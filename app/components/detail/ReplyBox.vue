<script setup lang="ts">
import type { ThreadView } from '@core/domain/threadView'
import { hasUploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/compose/attachments'
import { editorContextOf, quoteBlock } from '@core/compose/editing'
import { canReplyIn, canResolve, type ReviewVerdict } from '@core/domain/types'
import { canBeEmpty } from '@core/drafts/drafts'
import { REVIEW_BADGES, type Badge } from '~/badges'
import { services } from '~/composables/useWorkspace'
import { errorText } from '~/errorText'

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
const { setReplyPlacement, snapshots } = useWorkspace()
const {
  drafts,
  updateText,
  flushText,
  replaceInDraft,
  sendThreadDraft,
  queueThreadDraft,
  unqueueThreadDraft,
  setResolveOnSend,
  setReview,
  discard,
} = useDrafts()
const commands = usePrCommands()

const key = computed(() => props.view.thread.key)
const draft = computed(() => drafts.value.get(key.value) ?? null)

// The box is rebuilt per thread, so this picks up the saved draft.
const body = ref(draft.value?.body ?? '')
const busy = ref<'send' | 'queue' | 'review' | null>(null)
const actionError = ref<string | null>(null)
const editor = ref<{ focus(): void; appendBlock(text: string): void } | null>(null)

const editorContext = computed(() => editorContextOf(props.view))
const canReply = computed(() => canReplyIn(props.view.thread))
const hasText = computed(() => body.value.trim().length > 0)
// What's typed during a send would be lost, or left on screen but not in the draft.
const sending = computed(() => draft.value?.status === 'sending')
const isQueued = computed(() => draft.value?.status === 'queued')
const uploading = computed(() => hasUploadPlaceholder(body.value))

const review = computed(() => draft.value?.review ?? null)
const pendingReview = computed(() => snapshots.value.get(props.view.pr.key)?.pendingReview ?? null)
/** Comments already in the viewer's pending review, which go out with the review written here. */
const pendingComments = computed(() => (review.value ? (pendingReview.value?.comments ?? []) : []))
/** While a review is pending, GitHub puts every reply on code into it, so there's no other way to send. */
const joinsReview = computed(() => props.view.thread.kind === 'code' && pendingReview.value !== null)
const canSend = computed(
  () =>
    (hasText.value || canBeEmpty({ review: review.value }, pendingComments.value.length)) &&
    !busy.value &&
    !uploading.value,
)

// Starting a pending review on GitHub doesn't change the PR, so syncing doesn't notice
// it. Writing a review sends it along, and a reply on code can only join it.
const reviewMatters = computed(
  () => !props.inDiff && (review.value !== null || (props.view.thread.kind === 'code' && commands.canReview.value)),
)
watch(
  reviewMatters,
  matters => {
    if (matters)
      void services()
        .engine.refresh(props.view.pr.key)
        .catch(() => {})
  },
  { immediate: true },
)

const resolvable = computed(() => canResolve(props.view.thread))
const error = computed(() => actionError.value ?? draft.value?.error ?? null)

// A review chosen before the PR closed stays visible, so it's clear what sending does.
const reviewable = computed(
  () => props.view.thread.kind === 'main' && (commands.canReview.value || review.value !== null),
)

const VERDICTS: {
  value: ReviewVerdict
  label: string
  badge: Badge
  send: string
}[] = [
  { value: 'comment', label: 'Comment', badge: REVIEW_BADGES.commented, send: 'Submit review' },
  // The menu's tick is smaller than the verdict's circle.
  { value: 'approve', label: 'Approve', badge: { ...REVIEW_BADGES.approved, icon: 'i-lucide-check' }, send: 'Approve' },
  {
    value: 'request_changes',
    label: 'Request changes',
    badge: REVIEW_BADGES.changes_requested,
    send: 'Request changes',
  },
]
const verdict = computed(() => VERDICTS.find(v => v.value === review.value) ?? null)
const verdictMenu = computed(() => [
  VERDICTS.map(option => ({
    label: option.label,
    icon: option.badge.icon,
    ui: { itemLeadingIcon: option.badge.color === 'neutral' ? undefined : option.badge.text },
    type: 'checkbox' as const,
    checked: option.value === review.value,
    onSelect: () => setReview(props.view, option.value),
  })),
])

const placeholder = computed(() => {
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

watch(body, value => {
  if (value === (draft.value?.body ?? '')) return
  updateText(props.view, value)
})

onBeforeUnmount(() => void flushText(key.value))

async function run(what: NonNullable<typeof busy.value>, action: () => Promise<void>) {
  busy.value = what
  actionError.value = null
  try {
    await action()
  } catch (e) {
    actionError.value = errorText(e)
  } finally {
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

const addToReview = () => {
  if (!canSend.value) return
  return run('review', async () => {
    await sendThreadDraft(props.view, 'review')
  })
}

interface ReplyAction {
  id: 'send' | 'queue' | 'review'
  label: string
  tooltip: string
  run: () => Promise<void> | undefined
}

/**
 * Up to two ways to send, the first on Cmd+Enter and the second on Cmd+Shift+Enter.
 * On your own PR a reply can wait for your push. On a PR you review, a code-thread
 * reply can start a review instead, as on GitHub.
 */
const replyActions = computed<[ReplyAction, ReplyAction | null]>(() => {
  if (joinsReview.value) {
    return [
      {
        id: 'review',
        label: 'Add to review',
        tooltip: 'Add to your pending review. Nobody sees it until you submit the review.',
        run: addToReview,
      },
      null,
    ]
  }
  const sendNow: ReplyAction = { id: 'send', label: verdict.value?.send ?? 'Send now', tooltip: 'Send now', run: send }
  if (!commands.canReview.value) {
    if (isQueued.value) return [sendNow, null]
    return [
      sendNow,
      {
        id: 'queue',
        label: 'Send after push',
        tooltip: 'Send after the next push. Use {commit} to link the new commit.',
        run: queue,
      },
    ]
  }
  if (props.view.thread.kind !== 'code') return [sendNow, null]
  return [
    sendNow,
    {
      id: 'review',
      label: 'Start review',
      tooltip: 'Start a review with this reply. Nobody sees it until you submit the review.',
      run: addToReview,
    },
  ]
})
const primary = computed(() => replyActions.value[0])
const secondary = computed(() => replyActions.value[1])

/** In the diff, the editor shows while it's used or holds a draft, and is one line otherwise. */
const box = ref<HTMLElement | null>(null)
const { composing, onFocusOut, onEscape } = useComposing(box)
const editorShown = computed(() => !props.inDiff || composing.value || hasText.value || draft.value !== null)

async function startComposing() {
  composing.value = true
  await nextTick()
  editor.value?.focus()
}

const { focusRequest, quoteRequest } = useThreadNavigation()
// The reply shortcut is for the thread open in Conversation, not the many boxes in a diff.
watch(focusRequest, () => {
  if (!props.inDiff) editor.value?.focus()
})
watch(quoteRequest, request => {
  if (request?.threadKey === key.value) editor.value?.appendBlock(quoteBlock(request.text))
})
</script>

<template>
  <!-- `data-composer` tells the diff that focus here is someone writing. -->
  <footer
    ref="box"
    class="flex flex-col gap-2 border-default p-3"
    :class="side ? 'h-full border-l' : 'border-t'"
    :data-composer="inDiff || undefined"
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
          <div class="flex items-center gap-1" role="tablist" aria-label="Comment or review">
            <UButton
              label="Comment"
              role="tab"
              color="neutral"
              :aria-selected="!review"
              :variant="review ? 'ghost' : 'soft'"
              @click="setReview(view, null)"
            />
            <UDropdownMenu :items="verdictMenu" :content="{ align: 'start' }">
              <AppTooltip shortcut="reviewComment" text="Review the PR">
                <UButton
                  :label="verdict ? `Review · ${verdict.label}` : 'Review'"
                  :icon="verdict?.badge.icon"
                  trailing-icon="i-lucide-chevron-down"
                  role="tab"
                  :aria-selected="Boolean(verdict)"
                  :color="verdict?.badge.color ?? 'neutral'"
                  :variant="verdict ? 'soft' : 'ghost'"
                />
              </AppTooltip>
            </UDropdownMenu>
          </div>

          <template v-if="pendingComments.length">
            <span class="text-dimmed" aria-hidden="true">·</span>
            <DetailPendingComments :comments="pendingComments" />
          </template>
        </template>

        <template v-if="inDiff" #actions>
          <DetailSendButton
            :primary="primary"
            :secondary="secondary"
            :resolve-on-send="resolvable ? (draft?.resolveOnSend ?? false) : null"
            :busy="busy"
            :disabled="!canSend"
            :can-discard="draft !== null"
            @update:resolve-on-send="setResolveOnSend(view, $event)"
            @discard="discard(key)"
          />
        </template>

        <template v-else #tools>
          <AppTooltip
            shortcut="toggleReplyPlacement"
            :text="side ? 'Move reply below the thread' : 'Move reply to the right'"
          >
            <UButton
              :icon="side ? 'i-lucide-panel-bottom' : 'i-lucide-panel-right'"
              variant="ghost"
              color="neutral"
              :aria-label="side ? 'Move reply below the thread' : 'Move reply to the right'"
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

      <p v-if="isQueued" class="flex items-center gap-1.5 text-sm text-primary" role="status">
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
          <UButton :label="primary.label" :loading="busy === primary.id" :disabled="!canSend" @click="primary.run()" />
        </AppTooltip>
        <AppTooltip v-if="secondary" shortcut="sendAlternative" :text="secondary.tooltip">
          <UButton
            :label="secondary.label"
            variant="soft"
            :loading="busy === secondary.id"
            :disabled="!canSend"
            @click="secondary.run()"
          />
        </AppTooltip>

        <UCheckbox
          v-if="resolvable"
          :model-value="draft?.resolveOnSend ?? false"
          label="Resolve when sent"
          @update:model-value="setResolveOnSend(view, $event === true)"
        />
      </template>

      <span class="flex-1" />
      <UButton v-if="draft && canReply" label="Discard" variant="ghost" color="neutral" @click="discard(key)" />
      <DetailThreadActions :view="view" @error="actionError = $event" />
    </div>
  </footer>
</template>
