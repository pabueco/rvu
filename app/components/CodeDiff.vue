<script setup lang="ts">
import type { DiffSide } from '@core/domain/types'
import {
  FileDiff,
  hydratePartialDiff,
  processFile,
  type DiffLineAnnotation,
  type FileDiffContentsLoader,
  type FileDiffLoadedChangedFiles,
  type FileDiffMetadata,
  type FileDiffOptions,
  type SelectedLineRange,
} from '@pierre/diffs'
import { diffOptions, diffStyleFor, shouldLoadUpFront } from '~/lib/codeDisplay'
import { markCss, pierreSide, type LineMark } from '~/lib/diffMarks'
import { expanderIn, findLine, holdingScroll, lineBelowExpander } from '~/lib/diffRows'
import { errorText } from '~/lib/errorText'
import { scrollingPane } from '~/lib/scrollingPane'

type Contents = { old: string; new: string }
type LoadContents = () => Promise<Contents>
type LineRange = { side: DiffSide; start: number; end: number }
type Annotation = { key: string }
type Annotated = { key: string; side: DiffSide; line: number }

const props = defineProps<{
  /** Names the code for screen readers. */
  label: string
  /** One file's whole git patch, as `filePatch` writes it. */
  patch: string
  /** Loads both versions in full, which showing the hidden lines needs. Without it they stay hidden. */
  loadContents?: LoadContents
  /** Lines to tint, such as the ones a thread is about. */
  highlight?: LineRange | null
  /** Rows for the `annotation` slot, under a line. Line 0 is above the first hunk. */
  annotations?: Annotated[]
  /** Lines with a bar beside them. */
  marks?: LineMark[]
  /** Shows every line, not only the hunks. Needs `loadContents`, as a patch alone lacks the other lines. */
  wholeFile?: boolean
  /** Offers a "+" on line numbers, which can be dragged over a range. */
  commenting?: boolean
  /** One column whatever the layout setting, for a few lines in a card, where a split would only repeat them. */
  unified?: boolean
  /** A line to show, unfolding the unchanged lines around it if it's among them. Needs `loadContents` for those. */
  reveal?: { side: DiffSide; line: number } | null
}>()
const emit = defineEmits<{
  comment: [range: LineRange]
  /** Annotation rows may have moved, so whatever lines up with them measures again. */
  annotationsRendered: [targets: Map<string, HTMLElement>]
  /** The whole file is drawn, with its first changed row, to bring into view. */
  wholeFileShown: [firstChange: HTMLElement]
  /** The line `reveal` asked for is drawn, to bring into view. */
  revealed: [line: HTMLElement]
}>()
defineSlots<{
  /** Above the code. */
  default?: () => unknown
  /** Below the code. */
  footer?: () => unknown
  annotation?: (props: { annotationKey: string }) => unknown
}>()

/**
 * Unless the theme's own background is chosen, the diff sits on the app's surface, with the
 * app's quieter text for line numbers and separators. The theme's own colors stay for the
 * code and its changes. Pierre puts this in its last layer, after the theme.
 */
const APP_SURFACE = `
:host {
  --diffs-light-bg: var(--ui-bg);
  --diffs-dark-bg: var(--ui-bg);
  --diffs-fg-number-override: var(--ui-text-dimmed);
  --diffs-bg-separator-override: var(--ui-bg-elevated);
}`

/**
 * Keeps a split diff's columns equal. Pierre's can't get narrower than what's in them, so a
 * comment's one-line summary would widen its side. Pierre sets this itself on a diff it hasn't filled in yet.
 * Without line wrap its sides scroll on their own and are equal already, and lines need the width they take.
 */
const EQUAL_COLUMNS = `
[data-diff][data-overflow=wrap] { --diffs-code-grid: var(--diffs-grid-number-column-width) minmax(0, 1fr); }`

// The find bar's match colors from `main.css`, which page styles can't carry into the shadow root.
const FIND_HIGHLIGHTS = `
::highlight(find-match) { background-color: var(--color-yellow-200); color: var(--color-zinc-900); }
::highlight(find-current) { background-color: var(--color-yellow-400); color: var(--color-zinc-900); }
[data-find-hit] { -webkit-user-select: text; user-select: text; }`

const { codeDisplay } = usePreferences()
const colorMode = useColorMode()
const toast = useToast()

const host = ref<HTMLElement | null>(null)
const width = useElementWidth(host)
const diffStyle = computed(() => (props.unified ? 'unified' : diffStyleFor(codeDisplay.value.layout, width.value)))

function loadedFiles(diff: FileDiffMetadata, contents: Contents): FileDiffLoadedChangedFiles {
  return {
    oldFile: { name: diff.prevName ?? diff.name, contents: contents.old },
    newFile: { name: diff.name, contents: contents.new },
  }
}

/** Pierre asks for this only for a change or a rename, which have both versions. It only logs a failure, so the viewer is told here. */
function loaderOf(loadContents: LoadContents): FileDiffContentsLoader {
  return async diff => {
    try {
      return loadedFiles(diff, await loadContents())
    } catch (e) {
      // No lines will be shown, so the pane is the viewer's again.
      held = null
      toast.add({
        title: `Couldn’t load the file to show more lines: ${errorText(e)}`,
        color: 'error',
      })
      throw e
    }
  }
}

/**
 * A range dragged from one side to the other can't be put in order by its numbers,
 * so it's taken as the line it ended on.
 */
function rangeOf({ start, end, side = 'additions', endSide = side }: SelectedLineRange): LineRange {
  const diffSide: DiffSide = endSide === 'additions' ? 'new' : 'old'
  if (side !== endSide) return { side: diffSide, start: end, end }
  return { side: diffSide, start: Math.min(start, end), end: Math.max(start, end) }
}

/** Each annotation gets an empty element, which Vue fills through a Teleport. */
function annotationTarget(annotation: DiffLineAnnotation<Annotation>) {
  const element = document.createElement('div')
  element.dataset.annotationKey = annotation.metadata.key
  return element
}

/** Pierre keeps an annotation's element while it's unchanged, so the targets are read back from the page. */
const targets = shallowRef(new Map<string, HTMLElement>())
function readTargets() {
  const found = host.value?.querySelectorAll<HTMLElement>('[data-annotation-key]') ?? []
  targets.value = new Map([...found].map(element => [element.dataset.annotationKey!, element]))
  emit('annotationsRendered', targets.value)
}

// Kept as strings, so a new list with the same marks or annotations doesn't render the diff again.
const marksCss = computed(() => markCss(props.marks ?? []))
const annotationsJson = computed(() => JSON.stringify(props.annotations ?? []))

const options = computed((): FileDiffOptions<Annotation, undefined> => ({
  ...diffOptions<Annotation>(
    codeDisplay.value,
    diffStyle.value,
    colorMode.value === 'light' ? 'light' : 'dark',
    Boolean(props.loadContents),
  ),
  loadDiffFiles: props.loadContents && loaderOf(props.loadContents),
  expandUnchanged: props.wholeFile,
  unsafeCSS: [
    codeDisplay.value.themeBackground ? '' : APP_SURFACE,
    EQUAL_COLUMNS,
    FIND_HIGHLIGHTS,
    marksCss.value,
  ].join(''),
  enableGutterUtility: props.commenting,
  onGutterUtilityClick: (range: SelectedLineRange) => emit('comment', rangeOf(range)),
  renderAnnotation: annotationTarget,
  onPostRender: afterRender,
}))

// Kept as one object while the patch is the same, and both whole files are filled into it when
// lines are shown or `shouldLoadUpFront` asks for them. For a new object Pierre would rebuild the
// annotation rows, which drops the focus of a comment being typed in.
const fileDiff = computed(() => processFile(props.patch, { isGitDiff: true }))

/**
 * Set when the whole file is asked for, or another file opens whole, until a render shows it whole. Synchronous, so it's
 * set before the options change renders. Showing it whole waits on both versions loading.
 */
let revealFirstChange = false
watch(
  [fileDiff, () => props.wholeFile],
  ([, whole]) => {
    revealFirstChange = whole
  },
  { flush: 'sync', immediate: true },
)

/** Pierre draws in a shadow root. */
const drawnDiff = () => host.value?.querySelector('diffs-container')?.shadowRoot ?? null

/**
 * The line under a clicked "show lines" button, and where it was on screen. Lines shown over
 * the hunk below would push it down, so it's put back after each render until they're drawn.
 * The first time, that waits for both versions to load.
 */
let held: { side: DiffSide; line: number; top: number } | null = null

/** On click, as Pierre shows the lines then, and shift-click shows the whole gap. */
function holdLineBelow(event: MouseEvent) {
  const expander = expanderIn(event.composedPath())
  if (!expander) return

  const below = lineBelowExpander(expander, { wholeGap: event.shiftKey })
  held = below && { side: below.side, line: below.line, top: below.element.getBoundingClientRect().top }
}

function putHeldLineBack() {
  if (!held) return
  const root = drawnDiff()
  const row = root && findLine(root, held)
  const pane = row && scrollingPane(row)
  if (row && pane) {
    const paneTop = pane.getBoundingClientRect().top
    pane.scrollTop += holdingScroll({ heldTop: held.top, rowTop: row.getBoundingClientRect().top, paneTop })
  }
  if (!fileDiff.value?.isPartial) held = null
}

/** The line asked for, until a render has drawn it. */
let revealing: { side: DiffSide; line: number } | null = null

/**
 * Unfolds the gap holding the line asked for. Pierre unfolds nothing in a diff whose files
 * aren't loaded yet, so a partial diff waits for them: loading them asks again.
 */
function revealTarget() {
  const target = props.reveal
  revealing = target ?? null
  if (!target || !instance || (fileDiff.value?.isPartial && props.loadContents)) return

  instance.revealLine(target.line, pierreSide(target.side))
  emitRevealed()
}

function emitRevealed() {
  const root = drawnDiff()
  const row = revealing && root && findLine(root, revealing)
  if (!row) return
  revealing = null
  emit('revealed', row)
}

function afterRender() {
  readTargets()
  putHeldLineBack()
  emitRevealed()
  if (!revealFirstChange || fileDiff.value?.isPartial) return
  revealFirstChange = false
  // Pierre marks each row with what changed on it.
  const firstChange = drawnDiff()?.querySelector<HTMLElement>('[data-line-type^="change-"]')
  if (firstChange) emit('wholeFileShown', firstChange)
}

const selection = computed(() =>
  props.highlight ? { ...props.highlight, side: pierreSide(props.highlight.side) } : null,
)
/** Pierre keeps an annotation's element while its metadata is the same object. */
const metadataByKey = new Map<string, Annotation>()
function metadataOf(key: string): Annotation {
  let metadata = metadataByKey.get(key)
  if (!metadata) metadataByKey.set(key, (metadata = { key }))
  return metadata
}
const lineAnnotations = computed(() =>
  (JSON.parse(annotationsJson.value) as Annotated[]).map(({ key, side, line }): DiffLineAnnotation<Annotation> => ({
    side: pierreSide(side),
    lineNumber: line,
    metadata: metadataOf(key),
  })),
)

let instance: FileDiff<Annotation> | null = null

function render() {
  if (!instance || !host.value || !fileDiff.value) return
  instance.render({ fileDiff: fileDiff.value, containerWrapper: host.value, lineAnnotations: lineAnnotations.value })
  instance.setSelectedLines(selection.value)
}

/**
 * Redraws with the diff's height held. While Pierre rebuilds the code, WebKit lays the pane
 * out against the half-built diff and scrolls it to the top
 * (https://bugs.webkit.org/show_bug.cgi?id=308027). Pierre guards against this only in its
 * own edit mode. The layout read while held is the one WebKit would have clamped on.
 *
 * `rehighlight` drops Pierre's highlighted code, which it would otherwise reuse for a diff
 * whose files were filled in. Pierre offers that only as its theme change.
 */
function rerender({ rehighlight = false } = {}) {
  const element = host.value
  if (!instance || !element) return
  element.style.minHeight = `${element.offsetHeight}px`
  try {
    if (rehighlight) instance.onThemeChange()
    else instance.rerender()
    element.getBoundingClientRect()
  } finally {
    element.style.minHeight = ''
  }
}

/**
 * Pierre would grow a range from the lines tinted, instead of starting at the "+". The "+"
 * is its gutter utility, which carries these attributes.
 */
function clearTintOnPlus(event: PointerEvent) {
  const onPlus = event
    .composedPath()
    .some(
      el =>
        el instanceof HTMLElement &&
        (el.hasAttribute('data-utility-button') || el.hasAttribute('data-gutter-utility-slot')),
    )
  if (onPlus) instance?.setSelectedLines(null)
}

onMounted(() => {
  instance = new FileDiff(options.value)
  render()
  revealTarget()
})

watch(options, next => {
  instance?.setOptions(next)
  rerender()
})
watch(fileDiff, render)
watch(() => props.reveal, revealTarget, { flush: 'post' })
watch(
  [fileDiff, () => props.wholeFile, () => props.reveal],
  async ([diff]) => {
    if (!diff || !props.loadContents || !(shouldLoadUpFront(diff) || props.wholeFile || props.reveal)) return
    let contents: Contents
    try {
      contents = await props.loadContents()
    } catch {
      // The hunks stay readable with less color. Showing more lines tries again and says what failed.
      return
    }
    // Another file may be on screen by now. And showing lines while this loaded made Pierre
    // fill in the diff itself, which is then no longer partial.
    if (fileDiff.value !== diff || !diff.isPartial) return
    hydratePartialDiff('merge', diff, loadedFiles(diff, contents))
    rerender({ rehighlight: true })
    revealTarget()
  },
  { immediate: true },
)
watch(selection, next => instance?.setSelectedLines(next))
watch(lineAnnotations, next => {
  const focused = document.activeElement
  instance?.setLineAnnotations(next)
  rerender()
  // An annotation whose place in the list moved gets a new element, and Vue carries its
  // content over, which drops the focus of whatever was being typed in.
  if (focused instanceof HTMLElement && host.value?.contains(focused))
    void nextTick(() => {
      if (document.activeElement !== focused) focused.focus({ preventScroll: true })
    })
})

onBeforeUnmount(() => {
  instance?.cleanUp()
  instance = null
})
</script>

<template>
  <figure class="rounded-md border border-default overflow-hidden" :aria-label="label">
    <slot />
    <div ref="host" class="select-text" @pointerdown.capture="clearTintOnPlus" @click.capture="holdLineBelow" />
    <slot name="footer" />
    <Teleport v-for="[key, target] in targets" :key="key" :to="target">
      <slot name="annotation" :annotation-key="key" />
    </Teleport>
  </figure>
</template>
