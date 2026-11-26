<script setup lang="ts">
import {
  attachmentMarkdown,
  attachmentSizeError,
  classifyAttachment,
  uploadPlaceholder,
  withoutUploadPlaceholders,
  type AttachmentInfo,
} from '@core/compose/attachments'
import type { EditorContext } from '@core/compose/editing'
import { HostError } from '@core/sync/interfaces'
import { errorText } from '~/errorText'
import { copyText, openExternal } from '~/platform/tauri'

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

const { mentionables, loadMentionables, renderPreview, uploadAttachment, splitPreview, setSplitPreview } =
  useWorkspace()
const toast = useToast()

const text = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value),
})

// Only Write and Split are remembered. A thread opened on just the preview would hide
// the editor from whoever came to reply.
const savedMode = computed(() => (splitPreview.value ? 'split' : 'write'))
const mode = ref<'write' | 'split' | 'preview'>(savedMode.value)
watch(savedMode, saved => {
  mode.value = saved
})

function chooseMode(next: 'write' | 'split') {
  mode.value = next
  void setSplitPreview(next === 'split')
}

/** Below this, in CSS pixels, text and preview are too narrow side by side, so Split stacks them. */
const SIDE_BY_SIDE_MIN_WIDTH = 480

const root = ref<HTMLElement | null>(null)
const width = ref(0)
const rootSize = new ResizeObserver(([entry]) => {
  if (entry) width.value = entry.contentRect.width
})
watch(root, (element, previous) => {
  if (previous) rootSize.unobserve(previous)
  if (!element) return
  width.value = element.clientWidth
  rootSize.observe(element)
})
onUnmounted(() => rootSize.disconnect())

const sideBySide = computed(() => mode.value === 'split' && width.value >= SIDE_BY_SIDE_MIN_WIDTH)
/** Stacked under the text, the preview takes the text's height, as it does on its own. */
const previewTakesWriterHeight = computed(
  () => mode.value === 'preview' || (mode.value === 'split' && !sideBySide.value),
)

const editor = ref<{
  focus(): void
  focusEnd(): void
  insertBlock(text: string): void
  appendBlock(text: string): void
  insertParagraph(text: string, from: number, to: number): number
  replacePlaceholder(placeholder: string, insert: string): boolean
} | null>(null)

onMounted(() => void loadMentionables(props.context.repo))

const mentions = computed(() => mentionables.value[props.context.repo] ?? [])

const preview = ref<{ source: string; html: string } | null>(null)
const previewError = ref<string | null>(null)
const previewLoading = ref(false)

/** Each render is a call to GitHub, so Split waits for a pause in the typing. */
const LIVE_PREVIEW_DELAY_MS = 500
let latestRender = 0
let renderTimer: ReturnType<typeof setTimeout> | undefined

async function render() {
  const request = ++latestRender
  const source = text.value
  previewError.value = null
  previewLoading.value = false
  if (preview.value?.source === source) return
  if (!source.trim()) {
    preview.value = { source, html: '' }
    return
  }
  previewLoading.value = true
  try {
    const html = await renderPreview(props.context.repo, source)
    if (request === latestRender) preview.value = { source, html }
  } catch (e) {
    if (request === latestRender) previewError.value = errorText(e)
  } finally {
    if (request === latestRender) previewLoading.value = false
  }
}

watch(
  mode,
  current => {
    clearTimeout(renderTimer)
    if (current !== 'write') void render()
  },
  { immediate: true },
)

watch(text, () => {
  clearTimeout(renderTimer)
  if (mode.value === 'split') renderTimer = setTimeout(() => void render(), LIVE_PREVIEW_DELAY_MS)
  else if (mode.value === 'preview') void render()
})

onBeforeUnmount(() => clearTimeout(renderTimer))

const previewPane = ref<HTMLElement | null>(null)
/** The editor's last height while it was showing, which the preview alone takes over. */
const writerPane = ref<HTMLElement | null>(null)
const writerHeight = ref(0)
let writerPosition = 0
const writerSize = new ResizeObserver(([entry]) => {
  // Hidden for the preview, it measures nothing, and the last height should stay.
  const height = entry?.borderBoxSize[0]?.blockSize ?? 0
  if (height) writerHeight.value = height
})
watch(writerPane, (pane, previous) => {
  if (previous) writerSize.unobserve(previous)
  if (pane) writerSize.observe(pane)
})
onUnmounted(() => writerSize.disconnect())

/** Keeps the preview on the part being written. Only until the next edit if scrolled by hand. */
function followWriter() {
  const pane = previewPane.value
  if (pane && mode.value === 'split') pane.scrollTop = writerPosition * (pane.scrollHeight - pane.clientHeight)
}

function onWriterPosition(position: number) {
  writerPosition = position
  followWriter()
}

// A hidden pane has no height to scroll, so switching to Split has to catch up too.
watch([preview, mode], followWriter, { flush: 'post' })

/** Back from just the preview, so whatever comes next happens in a visible editor. */
function inEditor(action: () => void) {
  if (mode.value === 'preview') mode.value = savedMode.value
  void nextTick(action)
}

function insertSuggestion() {
  const { suggestion } = props.context
  if (suggestion) inEditor(() => editor.value?.insertBlock(suggestion))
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
  const repo = props.context.repo
  try {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const url = await uploadAttachment(repo, { name: info.name, contentType: info.contentType, bytes })
    finishUpload(placeholder, attachmentMarkdown(info.kind, info.name, url))
  } catch (e) {
    finishUpload(placeholder, '')
    const message = errorText(e)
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
    await openExternal(props.context.webUrl)
  } catch (e) {
    handoffOpen.value = true
    handoffError.value = errorText(e)
  }
}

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
        <AppTooltip text="Write">
          <UButton
            icon="i-lucide-pencil"
            aria-label="Write"
            role="tab"
            :aria-selected="mode === 'write'"
            :variant="mode === 'write' ? 'soft' : 'ghost'"
            color="neutral"
            @click="chooseMode('write')"
          />
        </AppTooltip>

        <AppTooltip shortcut="toggleSplitPreview" text="Show the preview next to the editor">
          <UButton
            icon="i-lucide-columns-2"
            aria-label="Split"
            role="tab"
            :aria-selected="mode === 'split'"
            :variant="mode === 'split' ? 'soft' : 'ghost'"
            color="neutral"
            @click="chooseMode('split')"
          />
        </AppTooltip>

        <AppTooltip text="Preview">
          <UButton
            icon="i-lucide-eye"
            aria-label="Preview"
            role="tab"
            :aria-selected="mode === 'preview'"
            :variant="mode === 'preview' ? 'soft' : 'ghost'"
            color="neutral"
            @click="mode = 'preview'"
          />
        </AppTooltip>
      </div>

      <span v-if="!$slots.intent && !compact" class="flex-1" />

      <AppTooltip v-if="context.suggestion" text="Insert a suggestion block with these lines">
        <UButton
          icon="i-lucide-file-diff"
          :label="compact ? undefined : 'Suggest change'"
          :aria-label="compact ? 'Suggest change' : undefined"
          variant="ghost"
          color="neutral"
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
          :participants="context.participants"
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
          <MarkdownBody v-else :html="preview.html" :variant="previewVariant" />
        </div>
      </div>
    </div>

    <UModal v-model:open="handoffOpen" title="Continue on GitHub" :description="handoffReason">
      <template #body>
        <div class="space-y-3 text-sm">
          <p>Your text gets copied, and GitHub opens where it goes. Paste the text there and add your file.</p>
          <p v-if="handoffError" class="text-sm text-error" role="alert">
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
