<script setup lang="ts">
import { hasUploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/compose/attachments'
import { suggestionBlock, type EditorContext } from '@core/compose/editing'
import type { ReplyHow } from '@core/compose/reply'
import { placeLabel, sideLines } from '@core/domain/codeLocation'
import { textWithin } from '@core/domain/diffHunk'
import { previewOf } from '@core/domain/preview'
import type { PullRequest } from '@core/domain/types'
import { writtenOnOlderHead, type NewCommentDraft } from '@core/drafts/drafts'
import { AGENT_ICON } from '~/lib/badges'
import { askAboutLines } from './askAboutLines'

/**
 * `hunks` are the file's, for suggesting changes to the lines commented on. With `autofocus`,
 * its editor takes the focus once it's there, such as when it was just started, and says so.
 */
const props = defineProps<{
  draft: NewCommentDraft
  pr: PullRequest
  hunks: string | null
  collapsed: boolean
  autofocus?: boolean
}>()
const emit = defineEmits<{ focused: []; toggle: [] }>()

const { snapshots } = useWorkspace()
const { updateNewComment, flushText, sendNewComment, discard } = useDrafts()
const commands = usePrCommands()
const attempt = useAttempt()
const { blocker } = useAgentQuestions()

const key = computed(() => props.draft.threadKey)
const place = computed(() => props.draft.anchor.place)

/** The lines commented on, where GitHub would apply a suggestion: on the new side. */
const suggestible = computed(() => {
  const lines = sideLines(place.value)
  return lines?.side === 'new' ? textWithin(props.hunks, lines) : []
})

const context = computed<EditorContext>(() => {
  const lines = suggestible.value
  return {
    kind: 'pr',
    repo: props.pr.repo,
    participants: [],
    suggestion: lines.length ? () => suggestionBlock(lines) : null,
    webUrl: `${props.pr.url}/files`,
  }
})

// The box is rebuilt per draft, so this picks up the saved text.
const body = ref(props.draft.body)
watch(body, value => {
  if (value !== props.draft.body) updateNewComment(key.value, value)
})
onBeforeUnmount(() => void flushText(key.value))

const uploading = computed(() => hasUploadPlaceholder(body.value))
const canSend = computed(() => body.value.trim().length > 0 && !uploading.value)

const olderHead = computed(() => writtenOnOlderHead(props.draft, props.pr))
const pendingReview = computed(() => snapshots.value.get(props.pr.key)?.pendingReview ?? null)

// Sent, it leaves this box for a thread on its line at once. A failure brings the box back, with the error.
function send(how: ReplyHow) {
  if (canSend.value) void attempt(() => sendNewComment(key.value, how))
}

/** A question is about lines, so a comment on the whole file has no Ask agent. */
const onLines = computed(() => place.value.subject === 'lines')

/** Why the text can't go to the agent instead, said in its tooltip. Typing can't fix a blocker, so it comes first. */
const cantAsk = computed(() => {
  const blocked = blocker(props.pr)
  if (blocked) return blocked.message
  return body.value.trim() ? null : 'Write a question first'
})

function askAgent() {
  if (onLines.value && !cantAsk.value) void attempt(() => askAboutLines(props.pr, props.draft, body.value.trim()))
}

const action = (how: ReplyHow, label: string, tooltip: string) => ({ id: how, label, tooltip, run: () => send(how) })
const sendNow = action('comment', 'Send now', 'Send now')

/** As a reply's: the first on Cmd+Enter, the second on Cmd+Shift+Enter. */
const actions = computed(() => {
  if (olderHead.value) return [sendNow, null] as const
  if (pendingReview.value)
    return [
      action('review', 'Add to review', 'Add to your pending review. Nobody sees it until you submit the review.'),
      null,
    ] as const
  if (!commands.canReview.value) return [sendNow, null] as const
  return [
    sendNow,
    action('review', 'Start review', 'Start a review with this comment. Nobody sees it until you submit the review.'),
  ] as const
})
const primary = computed(() => actions.value[0])
const secondary = computed(() => actions.value[1])

/** The editor shows while it's used or holds text, and is one line otherwise. */
const box = ref<HTMLElement | null>(null)
const { composing, onFocusIn, onFocusOut, onEscape } = useComposing(box)
const editorShown = computed(() => composing.value || props.autofocus || body.value.trim().length > 0)

const editor = ref<{ focus(): void } | null>(null)
watch([() => props.autofocus, editor], ([wanted, ready]) => {
  if (!wanted || !ready) return
  // It stays open once `autofocus` is taken back.
  composing.value = true
  ready.focus()
  emit('focused')
})

async function startComposing() {
  composing.value = true
  await nextTick()
  editor.value?.focus()
}
</script>

<template>
  <CommentCard :collapsed="collapsed" @toggle="emit('toggle')">
    <template #badges>
      <AppTooltip :text="placeLabel(place)">
        <UBadge label="Your draft" color="draft" variant="soft" class="shrink-0" />
      </AppTooltip>
    </template>

    <template #summary>{{ previewOf(body, 80) }}</template>

    <template #actions>
      <AppTooltip text="Discard">
        <UButton icon="i-lucide-trash-2" aria-label="Discard" variant="ghost" color="neutral" @click="discard(key)" />
      </AppTooltip>
    </template>

    <div ref="box" class="flex flex-col gap-2 p-3" @focusin="onFocusIn" @focusout="onFocusOut" @keydown.esc="onEscape">
      <UInput
        v-if="!editorShown"
        model-value=""
        readonly
        placeholder="Write a comment…"
        aria-label="Write a comment"
        class="w-full"
        @focus="startComposing"
      />
      <EditorReplyEditor
        v-else
        ref="editor"
        v-model="body"
        :context="context"
        placeholder="Write a comment… Use @ to mention someone."
        compact
        @submit="primary.run()"
        @submit-alternative="secondary?.run()"
      >
        <template #actions>
          <!-- Together, so when there's no room beside the tools they move below them as one. -->
          <div class="ms-auto flex items-center gap-1">
            <AppTooltip v-if="onLines" :text="cantAsk ?? undefined">
              <!-- The tooltip goes on this, because a disabled button gets no pointer events. -->
              <span class="inline-flex">
                <UButton
                  label="Ask agent"
                  :icon="AGENT_ICON"
                  variant="outline"
                  color="neutral"
                  :disabled="cantAsk !== null"
                  @click="askAgent"
                />
              </span>
            </AppTooltip>
            <DetailSendButton
              :primary="primary"
              :secondary="secondary"
              :resolve-on-send="null"
              :disabled="!canSend"
              :can-discard="false"
            />
          </div>
        </template>
      </EditorReplyEditor>

      <p v-if="olderHead" class="text-sm text-muted">
        Written on an earlier version. It goes out on its own, on that version.
      </p>
      <p v-if="uploading" class="text-sm text-muted" role="status">
        {{ UPLOAD_PENDING_MESSAGE }}
      </p>
      <p v-if="draft.error" class="text-sm text-error select-text" role="alert">
        {{ draft.error }}
      </p>
    </div>
  </CommentCard>
</template>
