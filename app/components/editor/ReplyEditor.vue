<script setup lang="ts">
import type { EditorContext } from '@core/compose/editing'
import { renderDocumentComment } from '~/lib/localMarkdown'
import type { ShortcutId } from '~/lib/shortcuts'
import type { EditorHandle } from './editorHandle'
import { useAttachmentUpload } from './useAttachmentUpload'
import { useMarkdownPreview, type EditorMode } from './useMarkdownPreview'

const props = defineProps<{
  context: EditorContext
  modelValue: string
  placeholder?: string
  /** Where an upload's result goes if this editor is gone by the time it finishes. */
  replaceDetached?: (placeholder: string, insert: string) => void
  /** Fills the height it's given, for the reply section next to the thread. */
  fill?: boolean
  readOnly?: boolean
  /** Its tools go under the text, ending in the `actions` slot, as in the diff's comment cards. */
  compact?: boolean
  /** The preview's styling, for an editor that stands in for a message. */
  previewVariant?: 'comment'
}>()
const emit = defineEmits<{
  'update:modelValue': [value: string]
  submit: []
  submitAlternative: []
}>()

const { mentionables, loadMentionables, renderPreview } = useWorkspace()
const { splitPreview, setSplitPreview } = usePreferences()

const text = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

// Only Write and Split are remembered. A thread opened on just the preview would hide
// the editor from whoever came to reply.
const savedMode = computed(() => (splitPreview.value ? 'split' : 'write'))
const mode = ref<EditorMode>(savedMode.value)
watch(savedMode, saved => {
  mode.value = saved
})

function chooseMode(next: EditorMode) {
  mode.value = next
  if (next !== 'preview') void setSplitPreview(next === 'split')
}

const MODES: { mode: EditorMode; icon: string; label: string; tooltip: string; shortcut?: ShortcutId }[] = [
  { mode: 'write', icon: 'i-lucide-pencil', label: 'Write', tooltip: 'Write' },
  {
    mode: 'split',
    icon: 'i-lucide-columns-2',
    label: 'Split',
    tooltip: 'Show the preview next to the editor',
    shortcut: 'toggleSplitPreview',
  },
  { mode: 'preview', icon: 'i-lucide-eye', label: 'Preview', tooltip: 'Preview' },
]

/** Below this, in CSS pixels, text and preview are too narrow side by side, so Split stacks them. */
const SIDE_BY_SIDE_MIN_WIDTH = 480

const root = ref<HTMLElement | null>(null)
const width = useElementWidth(root)

const sideBySide = computed(() => mode.value === 'split' && width.value >= SIDE_BY_SIDE_MIN_WIDTH)
/** Stacked under the text, the preview takes the text's height, as it does on its own. */
const previewTakesWriterHeight = computed(
  () => mode.value === 'preview' || (mode.value === 'split' && !sideBySide.value),
)

const editor = ref<EditorHandle | null>(null)

/** Mentions, suggestions and GitHub's website are only for text that goes to a PR. */
const pr = computed(() => (props.context.kind === 'pr' ? props.context : null))

onMounted(() => {
  if (pr.value) void loadMentionables(pr.value.repo)
})

const mentions = computed(() => (pr.value && mentionables.value[pr.value.repo]) ?? [])

const renderText = async (source: string) =>
  pr.value ? await renderPreview(pr.value.repo, source) : renderDocumentComment(source)

const { preview, previewError, previewLoading, previewPane, writerPane, writerHeight, onWriterPosition, followWriter } =
  useMarkdownPreview({ text, mode, render: renderText })

/** Back from just the preview, so whatever comes next happens in a visible editor. */
function inEditor(action: () => void) {
  if (mode.value === 'preview') mode.value = savedMode.value
  void nextTick(action)
}

const attempt = useAttempt()
const readingSuggestion = ref(false)

async function insertSuggestion() {
  const read = pr.value?.suggestion
  if (!read) return

  readingSuggestion.value = true
  await attempt(async () => {
    const suggestion = await read()
    inEditor(() => editor.value?.insertBlock(suggestion))
  })
  readingSuggestion.value = false
}

const { attach, handoffOpen, handoffReason } = useAttachmentUpload({
  context: () => props.context,
  editor,
  replaceDetached: (placeholder, insert) => props.replaceDetached?.(placeholder, insert),
})

defineExpose({
  focus: () => inEditor(() => editor.value?.focus()),
  focusEnd: () => inEditor(() => editor.value?.focusEnd()),
  appendBlock: (text: string) => inEditor(() => editor.value?.appendBlock(text)),
})
</script>

<template>
  <div ref="root" class="flex flex-col gap-1.5" :class="{ 'h-full min-h-0': fill }">
    <!-- With something to choose on the left, such as comment or review, the modes move right. -->
    <div class="flex flex-wrap items-center gap-1" :class="{ 'order-last': compact }">
      <slot name="intent" />

      <div
        class="flex items-center gap-0.5"
        :class="{ 'ms-auto': $slots.intent }"
        role="tablist"
        aria-label="Editor mode"
      >
        <AppTooltip v-for="option in MODES" :key="option.mode" :shortcut="option.shortcut" :text="option.tooltip">
          <UButton
            :icon="option.icon"
            :aria-label="option.label"
            role="tab"
            :aria-selected="mode === option.mode"
            :variant="mode === option.mode ? 'soft' : 'ghost'"
            color="neutral"
            size="sm"
            @click="chooseMode(option.mode)"
          />
        </AppTooltip>
      </div>

      <span v-if="!$slots.intent && !compact" class="flex-1" />

      <AppTooltip v-if="pr?.suggestion" text="Insert a suggestion block with these lines">
        <UButton
          icon="i-lucide-file-diff"
          :label="compact ? undefined : 'Suggest change'"
          :aria-label="compact ? 'Suggest change' : undefined"
          variant="ghost"
          color="neutral"
          size="sm"
          :loading="readingSuggestion"
          @click="insertSuggestion"
        />
      </AppTooltip>

      <slot name="tools" />

      <template v-if="compact">
        <span class="flex-1" />
        <slot name="actions" />
      </template>
    </div>

    <div class="gap-2" :class="[sideBySide ? 'grid grid-cols-2' : 'flex flex-col', { 'flex-1 min-h-0': fill }]">
      <!-- Kept mounted, so the cursor and undo history survive a look at the preview. -->
      <div v-show="mode !== 'preview'" ref="writerPane" class="min-w-0" :class="{ 'flex-1 basis-0 min-h-0': fill }">
        <EditorMarkdownEditor
          ref="editor"
          v-model="text"
          :placeholder="placeholder ?? 'Write a reply… Use @ to mention someone.'"
          :mentions="mentions"
          :participants="pr?.participants ?? []"
          :fill="fill"
          :read-only="readOnly"
          @submit="emit('submit')"
          @submit-alternative="emit('submitAlternative')"
          @files="attach"
          @position="onWriterPosition"
        />
      </div>

      <!--
        Below the thread, the editor alone sets the height, and the preview scrolls within
        it, so switching modes doesn't make the reply section jump.
      -->
      <div
        v-show="mode !== 'write'"
        class="min-w-0"
        :class="fill ? 'flex-1 basis-0 min-h-0 flex flex-col' : 'relative'"
        :style="!fill && previewTakesWriterHeight && writerHeight ? { height: `${writerHeight}px` } : undefined"
      >
        <div
          ref="previewPane"
          class="overflow-y-auto rounded-md border border-default p-2.5"
          :class="fill ? 'flex-1 min-h-0' : 'absolute inset-0'"
          aria-label="Preview"
          @load.capture="followWriter"
        >
          <!-- Split keeps the last render up, so the text doesn't flicker on each pause. -->
          <p v-if="previewLoading && (mode === 'preview' || !preview?.html)" class="text-sm text-muted">Rendering…</p>
          <p v-else-if="previewError" class="text-sm text-error" role="alert">
            {{ previewError }}
          </p>
          <p v-else-if="!preview?.html" class="text-sm text-muted">Nothing to preview.</p>
          <MarkdownBody v-else :html="preview.html" :variant="previewVariant" :local-images="!pr" />
        </div>
      </div>
    </div>

    <EditorUploadHandoff
      v-if="pr"
      v-model:open="handoffOpen"
      :reason="handoffReason"
      :text="text"
      :web-url="pr.webUrl"
    />
  </div>
</template>
