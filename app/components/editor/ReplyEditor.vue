<script setup lang="ts">
import { suggestionBlock } from '@core/actions/editing'
import type { ThreadView } from '@core/domain/threadView'
import { HostError } from '@core/sync/interfaces'
import { sanitizeHtml } from '~/platform/sanitize'
import { copyText, openExternal } from '~/platform/tauri'

const props = defineProps<{ view: ThreadView, modelValue: string }>()
const emit = defineEmits<{
  'update:modelValue': [value: string]
  'submit': []
  'submitAfterPush': []
}>()

const { mentionables, loadMentionables, renderPreview } = useWorkspace()

const text = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

const tab = ref<'write' | 'preview'>('write')
const editor = ref<{ focus(): void, insertBlock(text: string): void } | null>(null)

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
    preview.value = { source, html: sanitizeHtml(html) }
  }
  catch (e) {
    previewError.value = e instanceof HostError && e.kind === 'network'
      ? 'The preview comes from GitHub, and GitHub can’t be reached right now.'
      : e instanceof Error ? e.message : String(e)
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
const handoffError = ref<string | null>(null)

async function continueOnGitHub() {
  handoffError.value = null
  try {
    await copyText(text.value)
    // Starting a browser can take a while, and there's nothing left to do here.
    handoffOpen.value = false
    await openExternal(props.view.thread.url)
  }
  catch (e) {
    handoffOpen.value = true
    handoffError.value = e instanceof Error ? e.message : String(e)
  }
}

defineExpose({ focus: () => editor.value?.focus() })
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
      <UButton
        v-if="suggestion"
        icon="i-lucide-file-diff"
        label="Suggest change"
        size="xs"
        variant="ghost"
        color="neutral"
        title="Insert a suggestion block with these lines"
        @click="insertSuggestion"
      />
    </div>

    <!-- Kept mounted, so the cursor and undo history survive a look at the preview. -->
    <div v-show="tab === 'write'">
      <EditorMarkdownEditor
        ref="editor"
        v-model="text"
        placeholder="Write a reply… Use @ to mention someone."
        :mentions="mentions"
        :participants="participants"
        @submit="emit('submit')"
        @submit-after-push="emit('submitAfterPush')"
        @attachment="handoffOpen = true"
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
      <!-- eslint-disable-next-line vue/no-v-html -- sanitized when rendered -->
      <div v-else class="markdown-body select-text" v-html="preview.html" />
    </div>

    <UModal v-model:open="handoffOpen" title="Continue on GitHub" description="CodeComms can’t upload files, because GitHub has no API for comment attachments.">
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
