import { errorText } from '~/lib/errorText'

export type EditorMode = 'write' | 'split' | 'preview'

/** Each render is a call to GitHub, so Split waits for a pause in the typing. */
const LIVE_PREVIEW_DELAY_MS = 500

/**
 * The preview of the text being written: rendered by GitHub whenever it shows, kept as
 * tall as the writer, and in Split scrolled along with it. `writerPane` and `previewPane`
 * are template refs for the two panes.
 */
export function useMarkdownPreview(options: {
  text: Readonly<Ref<string>>
  mode: Readonly<Ref<EditorMode>>
  repo: () => string
}) {
  const { text, mode, repo } = options
  const { renderPreview } = useWorkspace()

  const preview = ref<{ source: string; html: string } | null>(null)
  const previewError = ref<string | null>(null)
  const previewLoading = ref(false)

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
      const html = await renderPreview(repo(), source)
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

  return {
    preview,
    previewError,
    previewLoading,
    previewPane,
    writerPane,
    writerHeight,
    onWriterPosition,
    followWriter,
  }
}
