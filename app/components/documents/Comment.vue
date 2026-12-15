<script setup lang="ts">
import { hasUploadPlaceholder, replacePlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/compose/attachments'
import type { DropdownMenuItem } from '@nuxt/ui'
import type { DocumentComment } from '@core/documents/comments'
import { previewOf } from '@core/domain/preview'
import { DOCUMENT_COMMENT_BADGES } from '~/lib/badges'
import { renderDocumentComment } from '~/lib/localMarkdown'

/** A comment on a document. Clicking it selects it, so its words stand out. */
const props = defineProps<{ comment: DocumentComment; selected: boolean }>()

const { selectedId, isFolded, toggleFold, edit, resolve, remove } = useDocumentComments()
const { editOf, updateEdit, dropEdit } = useCommentWriting()

const badge = computed(() => {
  const { status } = props.comment
  const { color } = DOCUMENT_COMMENT_BADGES[status.kind]

  if (status.kind === 'unsent') return { color, label: 'Unsent' }
  if (status.kind === 'resolved') return { color, label: 'Resolved' }
  return { color, label: `Sent in round ${status.round}` }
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
      <UBadge :label="badge.label" :color="badge.color" variant="soft" class="shrink-0" />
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

    <template #footer><DocumentsCommentWords :places="comment.places" /></template>
  </CommentCard>
</template>
