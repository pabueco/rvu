<script setup lang="ts">
import {
  attachmentMarkdown, attachmentSizeError, classifyAttachment, uploadPlaceholder, withoutUploadPlaceholders, type AttachmentInfo,
} from '@core/actions/attachments'
import { suggestionBlock } from '@core/actions/editing'
import type { ThreadView } from '@core/domain/threadView'
import { HostError } from '@core/sync/interfaces'
import { copyText, openExternal } from '~/platform/tauri'

const props = defineProps<{
  view: ThreadView
  modelValue: string
  placeholder?: string
  /** Where an upload's result goes if this editor is gone by the time it finishes. */
  replaceDetached?: (placeholder: string, insert: string) => void
}>()
const emit = defineEmits<{
  'update:modelValue': [value: string]
  'submit': []
  'submitAfterPush': []
}>()

const { mentionables, loadMentionables, renderPreview, uploadAttachment } = useWorkspace()
const toast = useToast()

const text = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

const tab = ref<'write' | 'preview'>('write')
const editor = ref<{
  focus(): void
  focusEnd(): void
  insertBlock(text: string): void
  appendBlock(text: string): void
  insertParagraph(text: string, from: number, to: number): number
  replacePlaceholder(placeholder: string, insert: string): boolean
} | null>(null)

onMounted(() => void loadMentionables(props.view.pr.repo))

const mentions = computed(() => mentionables.value[props.view.pr.repo] ?? [])
const participants = computed(() => [
  ...new Set(props.view.messages.flatMap(m => (m.actor ? [m.actor.login] : []))),
])

const preview = ref<{ source: string, html: string } | null>(null)
const previewError = ref<string | null>(null)
const previewLoading = ref(false)

async function showPreview() {
  tab.value = 'preview'
  previewError.value = null
  if (preview.value?.source === text.value) return
  if (!text.value.trim()) {
    preview.value = { source: text.value, html: '' }
    return
  }
  previewLoading.value = true
  const source = text.value
  try {
    const html = await renderPreview(props.view.pr.repo, source)
    preview.value = { source, html }
  }
  catch (e) {
    previewError.value = e instanceof Error ? e.message : String(e)
  }
  finally {
    previewLoading.value = false
  }
}

const suggestion = computed(() => suggestionBlock(props.view.thread))
function insertSuggestion() {
  tab.value = 'write'
  nextTick(() => editor.value?.insertBlock(suggestion.value!))
}

const handoffOpen = ref(false)
const handoffReason = ref('')
const handoffError = ref<string | null>(null)

function offerHandoff(reason: string) {
  handoffReason.value = reason
  handoffError.value = null
  handoffOpen.value = true
}

function finishUpload(placeholder: string, insert: string) {
  if (!editor.value?.replacePlaceholder(placeholder, insert)) props.replaceDetached?.(placeholder, insert)
}

async function upload(file: File, info: AttachmentInfo, placeholder: string) {
  const repo = props.view.pr.repo
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const url = await uploadAttachment(repo, { name: info.name, contentType: info.contentType, bytes })
    finishUpload(placeholder, attachmentMarkdown(info.kind, info.name, url))
  }
  catch (e) {
    finishUpload(placeholder, '')
    const message = e instanceof Error ? e.message : String(e)
    // The website lets anyone who can comment upload, so the handoff still works.
    if (e instanceof HostError && e.kind === 'not_found' && editor.value) offerHandoff(message)
    else toast.add({ title: `Couldn’t upload ${file.name}`, description: message, color: 'error' })
  }
}

function attach(files: File[], from: number, to: number) {
  let unsupported = false
  for (const file of files) {
    const info = classifyAttachment(file.name, file.type)
    if (!info) {
      unsupported = true
      continue
    }
    const sizeError = attachmentSizeError(file.name, info.kind, file.size)
    if (sizeError) {
      toast.add({ title: sizeError, color: 'error' })
      continue
    }
    const placeholder = uploadPlaceholder(info.name, crypto.randomUUID())
    // The next file goes after this one, and only the first replaces a selection.
    from = to = editor.value?.insertParagraph(placeholder, from, to) ?? from
    void upload(file, info, placeholder)
  }
  if (unsupported) offerHandoff('CodeComms can upload images and videos, but not this kind of file.')
}

async function continueOnGitHub() {
  handoffError.value = null
  try {
    await copyText(withoutUploadPlaceholders(text.value))
    // Starting a browser can take a while, and there's nothing left to do here.
    handoffOpen.value = false
    await openExternal(props.view.thread.url)
  }
  catch (e) {
    handoffOpen.value = true
    handoffError.value = e instanceof Error ? e.message : String(e)
  }
}

defineExpose({
  focus: () => editor.value?.focus(),
  focusEnd: () => editor.value?.focusEnd(),
  appendBlock(text: string) {
    tab.value = 'write'
    void nextTick(() => editor.value?.appendBlock(text))
  },
})
</script>

<template>
  <div class="space-y-1.5">
    <div class="flex items-center gap-1" role="tablist" aria-label="Editor mode">
      <UButton
        label="Write"
        size="xs"
        role="tab"
        :aria-selected="tab === 'write'"
        :variant="tab === 'write' ? 'soft' : 'ghost'"
        color="neutral"
        @click="tab = 'write'"
      />
      <UButton
        label="Preview"
        size="xs"
        role="tab"
        :aria-selected="tab === 'preview'"
        :variant="tab === 'preview' ? 'soft' : 'ghost'"
        color="neutral"
        @click="showPreview"
      />
      <span class="flex-1" />
      <AppTooltip v-if="suggestion" text="Insert a suggestion block with these lines">
        <UButton
          icon="i-lucide-file-diff"
          label="Suggest change"
          size="xs"
          variant="ghost"
          color="neutral"
          @click="insertSuggestion"
        />
      </AppTooltip>
    </div>

    <!-- Kept mounted, so the cursor and undo history survive a look at the preview. -->
    <div v-show="tab === 'write'">
      <EditorMarkdownEditor
        ref="editor"
        v-model="text"
        :placeholder="placeholder ?? 'Write a reply… Use @ to mention someone.'"
        :mentions="mentions"
        :participants="participants"
        @submit="emit('submit')"
        @submit-after-push="emit('submitAfterPush')"
        @files="attach"
      />
    </div>

    <div
      v-show="tab === 'preview'"
      class="max-h-80 min-h-[90px] overflow-y-auto rounded-md border border-default p-2.5"
      aria-label="Preview"
    >
      <p v-if="previewLoading" class="text-xs text-muted">
        Rendering…
      </p>
      <p v-else-if="previewError" class="text-xs text-error" role="alert">
        {{ previewError }}
      </p>
      <p v-else-if="!preview?.html" class="text-xs text-muted">
        Nothing to preview.
      </p>
      <MarkdownBody v-else :html="preview.html" />
    </div>

    <UModal v-model:open="handoffOpen" title="Continue on GitHub" :description="handoffReason">
      <template #body>
        <div class="space-y-3 text-sm">
          <p>Your text gets copied, and this thread opens on GitHub. Paste the text there and add your file.</p>
          <p v-if="handoffError" class="text-xs text-error" role="alert">
            {{ handoffError }}
          </p>
          <div class="flex justify-end gap-2">
            <UButton label="Cancel" variant="ghost" color="neutral" @click="handoffOpen = false" />
            <UButton label="Copy text and open GitHub" @click="continueOnGitHub" />
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
