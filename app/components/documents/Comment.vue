<script setup lang="ts">
import { hasUploadPlaceholder, replacePlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/compose/attachments'
import type { DropdownMenuItem } from '@nuxt/ui'
import { wordsState, type DocumentComment } from '@core/documents/comments'
import { previewOf } from '@core/domain/preview'
import { COMMENT_WORDS_BADGES, DOCUMENT_COMMENT_BADGES } from '~/lib/badges'
import { renderDocumentComment } from '~/lib/localMarkdown'

/** A comment on a document. Clicking it selects it, so its words stand out. */
const props = defineProps<{ comment: DocumentComment; selected: boolean }>()

const { commentedTextOf, selectedId, isFolded, toggleFold, edit, resolve, remove } = useDocumentComments()
const { editOf, updateEdit, dropEdit } = useCommentWriting()

const text = computed(() => commentedTextOf(props.comment.documentId))

const statusBadge = computed(() => {
  const { status } = props.comment
  const { color } = DOCUMENT_COMMENT_BADGES[status.kind]
  const look = { color, variant: 'soft', icon: undefined } as const

  if (status.kind === 'unsent') return { ...look, label: 'Unsent' }
  if (status.kind === 'resolved') return { ...look, label: 'Resolved' }
  return { ...look, label: `Sent in round ${status.round}` }
})

/** What became of its words says more than the round a comment was sent in. A resolved one is done either way. */
const badges = computed(() => {
  const { kind } = props.comment.status
  const words = wordsState(text.value, props.comment)
  if (kind === 'resolved' || words === 'same') return [statusBadge.value]

  const wordsBadge = COMMENT_WORDS_BADGES[words]
  return kind === 'unsent' ? [statusBadge.value, wordsBadge] : [wordsBadge]
})

const html = computed(() => renderDocumentComment(props.comment.body))

/** The text while it's being edited, else null. */
const edited = computed(() => editOf(props.comment.id))
const uploading = computed(() => hasUploadPlaceholder(edited.value ?? ''))
const canSave = computed(() => Boolean(edited.value?.trim()) && !uploading.value)
const editor = ref<{ focusEnd(): void } | null>(null)

/** Also offered while it's being edited, when it keeps what was typed. */
function startEdit() {
  if (edited.value === null) updateEdit(props.comment.id, props.comment.body)
}

/** The menu would hand the focus back to its button, which Edit wants in the editor. */
function onMenuClosed(event: Event) {
  if (edited.value === null) return
  event.preventDefault()
  editor.value?.focusEnd()
}

function save() {
  if (edited.value !== null && canSave.value) void edit(props.comment.id, edited.value)
}

/** An upload can finish while the card is folded, when there's no editor to put it in. */
function finishUpload(placeholder: string, insert: string) {
  const body = replacePlaceholder(edited.value ?? '', placeholder, insert)
  if (body !== null) updateEdit(props.comment.id, body)
}

const menu = computed<DropdownMenuItem[]>(() => [
  { label: 'Edit', icon: 'i-lucide-pencil', onSelect: startEdit },
  {
    label: 'Delete',
    icon: 'i-lucide-trash-2',
    color: 'error',
    onSelect: () => void remove(props.comment.id),
  },
])
</script>

<template>
  <CommentCard
    :collapsed="isFolded(comment)"
    :selected="selected"
    @toggle="toggleFold(comment.id)"
    @click="selectedId = comment.id"
  >
    <template #badges>
      <UBadge
        v-for="badge in badges"
        :key="badge.label"
        :icon="badge.icon"
        :label="badge.label"
        :color="badge.color"
        :variant="badge.variant"
        class="shrink-0"
      />
    </template>

    <template #summary>{{ previewOf(comment.body, 80) }}</template>

    <template #actions>
      <UButton
        v-if="comment.status.kind === 'sent'"
        label="Resolve"
        variant="outline"
        color="neutral"
        @click.stop="resolve(comment.id)"
      />
      <UDropdownMenu :items="menu" :content="{ align: 'end', onCloseAutoFocus: onMenuClosed }">
        <UButton icon="i-lucide-ellipsis" variant="ghost" color="neutral" aria-label="More" />
      </UDropdownMenu>
    </template>

    <div class="p-3">
      <MarkdownBody v-if="edited === null" :html="html" variant="comment" local-images />
      <EditorReplyEditor
        v-else
        ref="editor"
        :model-value="edited"
        :context="{ kind: 'document', documentId: comment.documentId }"
        :replace-detached="finishUpload"
        placeholder="Write a comment…"
        preview-variant="comment"
        compact
        @update:model-value="updateEdit(comment.id, $event)"
        @submit="save"
      >
        <template #actions>
          <UButton label="Cancel" variant="ghost" color="neutral" @click="dropEdit(comment.id)" />
          <AppTooltip shortcut="send" text="Save">
            <UButton label="Save" :disabled="!canSave" @click="save" />
          </AppTooltip>
        </template>
      </EditorReplyEditor>
      <div v-if="uploading" class="mt-2 text-sm text-muted" role="status">{{ UPLOAD_PENDING_MESSAGE }}</div>
    </div>

    <template #footer><DocumentsCommentWords :places="comment.places" :text="text" /></template>
  </CommentCard>
</template>
