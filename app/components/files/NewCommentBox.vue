<script setup lang="ts">
import { hasUploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/compose/attachments'
import { suggestionBlock, type EditorContext } from '@core/compose/editing'
import type { ReplyHow } from '@core/compose/reply'
import { placeLabel, sideLines } from '@core/domain/codeLocation'
import { previewOf } from '@core/domain/preview'
import type { PullRequest } from '@core/domain/types'
import { writtenOnOlderHead, type NewCommentDraft } from '@core/drafts/drafts'
import { errorText } from '~/errorText'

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

const key = computed(() => props.draft.threadKey)
const place = computed(() => props.draft.anchor.place)

const context = computed<EditorContext>(() => {
  const lines = sideLines(place.value)
  return {
    repo: props.pr.repo,
    participants: [],
    suggestion:
      lines?.side === 'new'
        ? suggestionBlock({ kind: 'code', diffHunk: props.hunks, lineRange: lines, isOutdated: false })
        : null,
    webUrl: `${props.pr.url}/files`,
  }
})

// The box is rebuilt per draft, so this picks up the saved text.
const body = ref(props.draft.body)
watch(body, value => {
  if (value !== props.draft.body) updateNewComment(key.value, value)
})
onBeforeUnmount(() => void flushText(key.value))

const busy = ref<ReplyHow | null>(null)
const actionError = ref<string | null>(null)
const error = computed(() => actionError.value ?? props.draft.error)
const uploading = computed(() => hasUploadPlaceholder(body.value))
const canSend = computed(() => body.value.trim().length > 0 && !busy.value && !uploading.value)

const olderHead = computed(() => writtenOnOlderHead(props.draft, props.pr))
const pendingReview = computed(() => snapshots.value.get(props.pr.key)?.pendingReview ?? null)

async function send(how: ReplyHow) {
  if (!canSend.value) return
  busy.value = how
  actionError.value = null
  try {
    await sendNewComment(key.value, how)
  } catch (e) {
    actionError.value = errorText(e)
  } finally {
    busy.value = null
  }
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
const composing = ref(false)
const editorShown = computed(() => composing.value || props.autofocus || body.value.trim().length > 0)

const editor = ref<{ focus(): void } | null>(null)
watch([() => props.autofocus, editor], ([wanted, ready]) => {
  if (!wanted || !ready) return
  ready.focus()
  emit('focused')
})

async function startComposing() {
  composing.value = true
  await nextTick()
  editor.value?.focus()
}

/** Leaving for something inside, such as the send menu's button, is still using it. */
function onFocusOut(event: FocusEvent) {
  const box = event.currentTarget as HTMLElement
  if (!box.contains(event.relatedTarget as Node | null)) composing.value = false
}
</script>

<template>
  <FilesCommentCard :collapsed="collapsed" @toggle="emit('toggle')">
    <template #badges>
      <AppTooltip :text="placeLabel(place)">
        <UBadge label="Your draft" variant="soft" class="shrink-0" />
      </AppTooltip>
    </template>
    <template #summary>{{ previewOf(body, 80) }}</template>
    <template #actions>
      <AppTooltip text="Discard">
        <UButton icon="i-lucide-trash-2" aria-label="Discard" variant="ghost" color="neutral" @click="discard(key)" />
      </AppTooltip>
    </template>

    <div class="flex flex-col gap-2 p-3" @focusout="onFocusOut">
      <UButton
        v-if="!editorShown"
        label="Write a comment…"
        variant="outline"
        color="neutral"
        block
        class="justify-start font-normal text-dimmed"
        @click="startComposing"
      />
      <EditorReplyEditor
        v-else
        ref="editor"
        v-model="body"
        :context="context"
        placeholder="Write a comment… Use @ to mention someone."
        :read-only="draft.status === 'sending'"
        compact
        @submit="primary.run()"
        @submit-alternative="secondary?.run()"
      >
        <template #actions>
          <DetailSendButton
            :primary="primary"
            :secondary="secondary"
            :resolve-on-send="null"
            :busy="busy"
            :disabled="!canSend"
            :can-discard="false"
          />
        </template>
      </EditorReplyEditor>
      <p v-if="olderHead" class="text-sm text-muted">
        Written on an earlier version. It goes out on its own, on that version.
      </p>
      <p v-if="uploading" class="text-sm text-muted" role="status">
        {{ UPLOAD_PENDING_MESSAGE }}
      </p>
      <p v-if="error" class="text-sm text-error select-text" role="alert">
        {{ error }}
      </p>
    </div>
  </FilesCommentCard>
</template>
