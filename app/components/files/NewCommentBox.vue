<script setup lang="ts">
import { hasUploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/compose/attachments'
import { suggestionBlock, type EditorContext } from '@core/compose/editing'
import type { ReplyHow } from '@core/compose/reply'
import { placeLabel } from '@core/domain/codeLocation'
import type { PullRequest } from '@core/domain/types'
import { writtenOnOlderHead, type NewCommentDraft } from '@core/drafts/drafts'
import { errorText } from '~/errorText'

/** `patch` is the file's, for suggesting changes to the lines commented on. */
/** With `autofocus`, its editor takes the focus, such as when it was just started, and says so with `focused`. */
const props = defineProps<{ draft: NewCommentDraft; pr: PullRequest; patch: string | null; autofocus?: boolean }>()
const emit = defineEmits<{ focused: [] }>()

const { snapshots } = useWorkspace()
const { updateNewComment, flushText, sendNewComment, discard } = useDrafts()
const commands = usePrCommands()

const key = computed(() => props.draft.threadKey)
const place = computed(() => props.draft.anchor.place)

const context = computed<EditorContext>(() => {
  const lines = place.value.subject === 'lines' && place.value.side === 'new' ? place.value : null
  return {
    repo: props.pr.repo,
    participants: [],
    suggestion: lines
      ? suggestionBlock({ kind: 'code', diffHunk: props.patch, lineRange: lines, isOutdated: false })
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

interface SendAction {
  how: ReplyHow
  label: string
  tooltip: string
}

const SEND_NOW: SendAction = { how: 'comment', label: 'Send now', tooltip: 'Send now' }

/** As a reply's: the first on Cmd+Enter, the second on Cmd+Shift+Enter. */
const actions = computed<[SendAction, SendAction | null]>(() => {
  if (olderHead.value) return [SEND_NOW, null]
  if (pendingReview.value)
    return [
      {
        how: 'review',
        label: 'Add to review',
        tooltip: 'Add to your pending review. Nobody sees it until you submit the review.',
      },
      null,
    ]
  if (!commands.canReview.value) return [SEND_NOW, null]
  return [
    SEND_NOW,
    {
      how: 'review',
      label: 'Start review',
      tooltip: 'Start a review with this comment. Nobody sees it until you submit the review.',
    },
  ]
})
const primary = computed(() => actions.value[0])
const secondary = computed(() => actions.value[1])

const editor = ref<{ focus(): void } | null>(null)
watch(
  () => props.autofocus,
  wanted => {
    if (!wanted) return
    editor.value?.focus()
    emit('focused')
  },
  { immediate: true, flush: 'post' },
)
</script>

<template>
  <UCard :ui="{ root: 'w-full', header: 'px-3 py-2 sm:px-3', body: 'flex flex-col gap-2 p-3 sm:p-3' }">
    <template #header>
      <div class="flex items-center gap-2">
        <UBadge :label="placeLabel(place)" variant="outline" color="neutral" />
        <span class="text-sm text-muted">New comment</span>
      </div>
    </template>
    <EditorReplyEditor
      ref="editor"
      v-model="body"
      :context="context"
      placeholder="Write a comment… Use @ to mention someone."
      :read-only="draft.status === 'sending'"
      @submit="send(primary.how)"
      @submit-alternative="secondary && send(secondary.how)"
    />
    <p v-if="olderHead" class="text-sm text-muted">
      Written on an earlier version. It goes out on its own, on that version.
    </p>
    <p v-if="uploading" class="text-sm text-muted" role="status">
      {{ UPLOAD_PENDING_MESSAGE }}
    </p>
    <p v-if="error" class="text-sm text-error select-text" role="alert">
      {{ error }}
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <AppTooltip shortcut="send" :text="primary.tooltip">
        <UButton
          :label="primary.label"
          :loading="busy === primary.how"
          :disabled="!canSend"
          @click="send(primary.how)"
        />
      </AppTooltip>
      <AppTooltip v-if="secondary" shortcut="sendAlternative" :text="secondary.tooltip">
        <UButton
          :label="secondary.label"
          variant="soft"
          :loading="busy === secondary.how"
          :disabled="!canSend"
          @click="send(secondary.how)"
        />
      </AppTooltip>
      <span class="flex-1" />
      <UButton label="Discard" variant="ghost" color="neutral" @click="discard(key)" />
    </div>
  </UCard>
</template>
