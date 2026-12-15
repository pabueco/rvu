<script setup lang="ts">
import { hasUploadPlaceholder, replacePlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/compose/attachments'
import { previewOf } from '@core/domain/preview'
import type { CommentDraft } from '~/composables/useDocumentComments'

/** The comment being written. It takes the focus when it opens, and Escape drops it. */
const props = defineProps<{ draft: CommentDraft }>()

const { updateDraft, dropDraft, addDraft } = useDocumentComments()

const body = computed({ get: () => props.draft.body, set: updateDraft })
const folded = ref(false)
const uploading = computed(() => hasUploadPlaceholder(body.value))
const canAdd = computed(() => body.value.trim().length > 0 && !uploading.value)

const editor = ref<{ focus(): void } | null>(null)
onMounted(() => editor.value?.focus())

function add() {
  if (canAdd.value) void addDraft()
}

/** An upload can finish while the card is folded, when there's no editor to put it in. */
function finishUpload(placeholder: string, insert: string) {
  body.value = replacePlaceholder(body.value, placeholder, insert) ?? body.value
}
</script>

<template>
  <CommentCard :collapsed="folded" selected @toggle="folded = !folded">
    <template #badges>
      <UBadge label="Your draft" color="draft" variant="soft" class="shrink-0" />
    </template>

    <template #summary>{{ previewOf(body, 80) }}</template>

    <template #actions>
      <AppTooltip text="Discard">
        <UButton icon="i-lucide-trash-2" aria-label="Discard" variant="ghost" color="neutral" @click="dropDraft" />
      </AppTooltip>
    </template>

    <div class="p-3" @keydown.esc="dropDraft">
      <EditorReplyEditor
        ref="editor"
        v-model="body"
        :context="{ kind: 'document', documentId: draft.documentId }"
        :replace-detached="finishUpload"
        placeholder="Write a comment…"
        preview-variant="comment"
        compact
        @submit="add"
      >
        <template #actions>
          <AppTooltip shortcut="send" text="Add comment">
            <UButton label="Add comment" :disabled="!canAdd" @click="add" />
          </AppTooltip>
        </template>
      </EditorReplyEditor>
      <div v-if="uploading" class="mt-2 text-sm text-muted" role="status">{{ UPLOAD_PENDING_MESSAGE }}</div>
    </div>

    <template #footer><DocumentsCommentWords :places="draft.places" /></template>
  </CommentCard>
</template>
