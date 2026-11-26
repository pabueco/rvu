<script setup lang="ts">
import { hasUploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/compose/attachments'
import { editorContextOf } from '@core/compose/editing'
import type { ThreadView } from '@core/domain/threadView'
import type { ConvEvent } from '@core/domain/types'
import { editKey, editTargetOf, isEdit, isEditStale } from '@core/drafts/drafts'

/**
 * Edits a message already on GitHub. What's typed is an edit draft, so it outlives this
 * editor: leaving and coming back, or restarting, opens it again with the text.
 */
const props = defineProps<{ event: ConvEvent; view: ThreadView; previewVariant?: 'comment' }>()
const emit = defineEmits<{ close: [] }>()

const { snapshots } = useWorkspace()
const { drafts, updateEditText, saveEdit, flushText, discard, replaceInDraft } = useDrafts()

const key = computed(() => editKey(props.view.pr.key, props.event.id))
const draft = computed(() => {
  const found = drafts.value.get(key.value)
  return found && isEdit(found) ? found : null
})

// Taken once, with the text the editor starts from. Following the message as syncs change it
// would hide a change made on GitHub while this was open, and saving would replace it.
const target = draft.value?.edit ?? editTargetOf(props.view.thread.key, props.event)
const text = ref(draft.value?.body ?? target?.original ?? '')
const editor = ref<{ focusEnd(): void } | null>(null)
const uploading = computed(() => hasUploadPlaceholder(text.value))
const sending = computed(() => draft.value?.status === 'sending')
const stale = computed(() => draft.value !== null && isEditStale(draft.value, snapshots.value.get(props.view.pr.key)))

watch(text, value => {
  if (target) updateEditText(props.view.pr.key, target, value)
})
// Saved or discarded from its card. Typing the original text back also removes it, but then
// the editor is still in use.
watch(draft, (current, previous) => {
  if (previous && !current && text.value === previous.body) emit('close')
})
onBeforeUnmount(() => void flushText(key.value))

async function save() {
  if (!text.value.trim() || sending.value || uploading.value) return
  // A failure keeps the editor open, with the error on the draft.
  if (await saveEdit(key.value)) emit('close')
}

async function cancel() {
  emit('close')
  await discard(key.value)
}

defineExpose({ focusEnd: () => editor.value?.focusEnd() })
</script>

<template>
  <div class="mt-1 space-y-2">
    <EditorReplyEditor
      ref="editor"
      v-model="text"
      :context="editorContextOf(view)"
      :read-only="sending"
      :preview-variant="previewVariant"
      :replace-detached="(placeholder, insert) => replaceInDraft(key, placeholder, insert)"
      placeholder="Write something… Use @ to mention someone."
      @submit="save"
    />
    <p v-if="uploading" class="text-sm text-muted" role="status">
      {{ UPLOAD_PENDING_MESSAGE }}
    </p>
    <p v-if="stale" class="text-sm text-warning" role="alert">
      Changed on GitHub since you started editing. Saving replaces that version.
    </p>
    <p v-else-if="draft?.error" class="text-sm text-error select-text" role="alert">
      {{ draft.error }}
    </p>
    <div class="flex justify-end gap-2">
      <UButton label="Cancel" variant="ghost" color="neutral" :disabled="sending" @click="cancel" />
      <AppTooltip shortcut="send" text="Save">
        <UButton label="Save" :loading="sending" :disabled="!text.trim() || uploading" @click="save" />
      </AppTooltip>
    </div>
  </div>
</template>
