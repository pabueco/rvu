<script setup lang="ts">
import type { FileChange } from '@core/domain/prFiles'
import type { CommentPlace, PullRequest } from '@core/domain/types'
import type { SideLines } from '@core/domain/codeLocation'
import { isCollapsed, settledOf } from '@core/views/commentCollapse'
import { commentItems, type CommentItem } from '@core/views/diffComments'
import { COMMENT_COLUMN, COMMENT_GAP, commentLayoutFor, MIN_CODE_WIDTH_BESIDE } from '~/codeDisplay'
import type { LineMark } from '~/diffMarks'
import { errorText } from '~/errorText'

/** A file's diff with its threads and new comments, at their lines or beside them. */
const props = defineProps<{
  pr: PullRequest
  file: FileChange
  patch: string
  loadContents?: () => Promise<{ old: string; new: string }>
  /** What scrolls the diff, to bring lines into view. */
  scroller: HTMLElement | null
}>()

const files = usePrFiles()
const { drafts: allDrafts, newCommentsOn, startNewComment } = useDrafts()
const { codeDisplay } = useCodeDisplay()
const toast = useToast()

const commenting = computed(() => files.canCommentOn(props.file.path))
const drafts = computed(() =>
  newCommentsOn(props.pr.key, props.file.path).filter(draft => files.showsPlace(props.file.path, draft.anchor.place)),
)
const items = computed(() => commentItems(files.threadsShownFor(props.file.path), drafts.value, props.pr.headOid))
const itemOf = computed(
  () => new Map<string, CommentItem>([...items.value.above, ...items.value.onLines].map(item => [item.key, item])),
)

const anchors = shallowRef(new Map<string, HTMLElement>())
/**
 * Items whose lines the diff didn't draw, such as lines only shown once expanded. They go
 * above the first hunk rather than nowhere.
 */
const undrawn = ref(new Set<string>())
function onRendered(targets: Map<string, HTMLElement>) {
  anchors.value = targets
  undrawn.value = new Set(annotations.value.flatMap(({ key }) => (targets.has(key) ? [] : [key])))
}
const above = computed(() => [...items.value.above, ...items.value.onLines.filter(({ key }) => undrawn.value.has(key))])
const atLines = computed(() => items.value.onLines.filter(({ key }) => !undrawn.value.has(key)))
/** The item at a key, as a list of none or one, for the slots that are given only a key. */
function itemsAt(key: string): CommentItem[] {
  const item = itemOf.value.get(key)
  return item ? [item] : []
}

const container = ref<HTMLElement | null>(null)
const width = ref(0)
const resized = new ResizeObserver(([entry]) => {
  if (entry) width.value = entry.contentRect.width
})
// Read at once, so a diff doesn't first draw inline and then move its comments aside.
watch(container, (element, previous) => {
  if (previous) resized.unobserve(previous)
  if (!element) return
  width.value = element.clientWidth
  resized.observe(element)
})
onBeforeUnmount(() => resized.disconnect())

/** Dragged like the reply pane, and never so wide that the layout would flip under the cursor. */
const {
  el: column,
  size: wantedColumn,
  onMouseDown,
  onTouchStart,
  onDoubleClick,
} = useResizable(
  'codecomms-comments',
  computed(() => ({
    side: 'right' as const,
    unit: 'px' as const,
    storage: 'local' as const,
    defaultSize: COMMENT_COLUMN.default,
    minSize: COMMENT_COLUMN.min,
    maxSize: Math.max(
      COMMENT_COLUMN.min,
      Math.min(COMMENT_COLUMN.max, width.value - MIN_CODE_WIDTH_BESIDE - COMMENT_GAP),
    ),
  })),
)
const layout = computed(() => commentLayoutFor(codeDisplay.value.comments, width.value, wantedColumn.value))

/**
 * The column stays while comments can be written, so starting one doesn't narrow the code
 * under the cursor. A diff that can have none keeps its whole width.
 */
const besideWidth = computed(() =>
  (commenting.value || itemOf.value.size > 0) && layout.value.placement === 'beside' ? layout.value.column : null,
)
const beside = computed(() => besideWidth.value !== null)

/** Beside the diff, a card lines up with its first line. Between the lines, it goes after the last. */
const annotations = computed(() =>
  items.value.onLines.map(({ key, lines }) => ({
    key,
    side: lines.side,
    line: beside.value ? lines.start : lines.end,
  })),
)
const marginCards = computed(() => [
  ...above.value.map(({ key }) => ({ key, anchor: 'top' as const })),
  ...atLines.value.map(({ key }) => ({ key, anchor: anchors.value.get(key) ?? null })),
])

const marks = computed(() =>
  atLines.value.flatMap((item): LineMark[] =>
    item.kind === 'thread' ? [{ ...item.lines, tone: item.thread.needsYou ? 'attention' : 'neutral' }] : [],
  ),
)

const hovered = ref<string | null>(null)
/** The card with focus in it, which keeps its lines tinted while the mouse is elsewhere. */
const focused = ref<string | null>(null)
/** The card whose reply box has the focus, which doesn't fold under the viewer. */
const writing = ref<string | null>(null)
/** The new comment opened from Drafts, whose lines stay tinted until another card is used. */
const picked = ref<string | null>(null)
const highlight = computed<SideLines | null>(() => {
  const key = hovered.value ?? focused.value ?? picked.value
  return (key && itemOf.value.get(key)?.lines) || null
})

/** Sets or clears `current`'s card, leaving another card's alone. */
const track = (current: Ref<string | null>, key: string, on: boolean) => {
  if (on) current.value = key
  else if (current.value === key) current.value = null
}

/** Not `scrollIntoView`, which can also move the page behind the pane. */
function scrollTo(element: HTMLElement | null | undefined) {
  const pane = props.scroller
  if (!element || !pane) return
  pane.scrollTop += element.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 3
}

function showLines(key: string) {
  picked.value = key
  scrollTo(anchors.value.get(key))
}

/** A reply waiting in a thread, whose card never folds by itself and says so when folded by hand. */
const hasDraft = (item: CommentItem) => item.kind === 'thread' && allDrafts.value.has(item.key)
const collapsed = (item: CommentItem) =>
  isCollapsed(settledOf(item), files.foldChoices.value.get(item.key), writing.value === item.key || hasDraft(item))

/** The new comment whose box takes the focus once it's there. */
const focusing = ref<string | null>(null)

async function startComment(place: CommentPlace) {
  try {
    focusing.value = await startNewComment(props.pr, props.file.path, place)
  } catch (e) {
    toast.add({ title: `Couldn’t start a comment: ${errorText(e)}`, color: 'error' })
  }
}

/** Locally, the old side is the local merge base, whose line numbers may not be GitHub's. */
function onComment(lines: SideLines) {
  if (files.source.value === 'local' && lines.side === 'old') return
  void startComment({ subject: 'lines', ...lines, startSide: lines.side })
}

/**
 * A new comment opened from Drafts: once the diff has drawn it, the pane goes to its lines,
 * or to the top for one above the first hunk, and its box takes the cursor.
 */
watch(
  [files.revealRequest, itemOf, anchors],
  ([request, shown, drawn]) => {
    const item = request && shown.get(request.key)
    if (!item) return
    const anchor = drawn.get(item.key)
    if (item.lines && !anchor && !undrawn.value.has(item.key)) return
    if (anchor) showLines(item.key)
    else scrollTo(container.value)
    files.setFold(item, false)
    focusing.value = item.key
    files.revealRequest.value = null
  },
  { flush: 'post', immediate: true },
)

const bindings = (item: CommentItem) => ({
  item,
  pr: props.pr,
  hunks: props.file.patch,
  collapsed: collapsed(item),
  hasDraft: hasDraft(item),
  autofocus: item.key === focusing.value,
  onHover: (on: boolean) => track(hovered, item.key, on),
  onFocus: (on: boolean) => track(focused, item.key, on),
  onWriting: (on: boolean) => track(writing, item.key, on),
  onToggle: () => files.setFold(item, !collapsed(item)),
  onFocused: () => {
    focusing.value = null
  },
})

defineExpose({ startComment })
</script>

<template>
  <div ref="container" :class="beside ? 'flex items-start' : 'space-y-2'">
    <template v-if="!beside">
      <FilesDiffComment v-for="item in above" :key="item.key" v-bind="bindings(item)" />
    </template>
    <CodeDiff
      class="min-w-0 flex-1"
      :label="`Changes in ${file.path}`"
      :patch="patch"
      :load-contents="loadContents"
      :annotations="annotations"
      :marks="marks"
      :highlight="highlight"
      :commenting="commenting"
      @comment="onComment"
      @annotations-rendered="onRendered"
    >
      <!-- Inside Pierre's code, which would otherwise lend it the code's font. -->
      <template #annotation="{ annotationKey }">
        <div v-if="!beside" class="max-w-[720px] p-2 font-sans text-base/normal text-default whitespace-normal">
          <FilesDiffComment v-for="item in itemsAt(annotationKey)" :key="item.key" v-bind="bindings(item)" />
        </div>
      </template>
    </CodeDiff>
    <template v-if="beside">
      <div class="flex shrink-0 justify-center self-stretch" :style="{ width: `${COMMENT_GAP}px` }">
        <UDashboardResizeHandle
          class="h-full border-l border-default before:transition-colors hover:before:bg-primary/40 active:before:bg-primary/60"
          @mousedown="onMouseDown"
          @touchstart="onTouchStart"
          @dblclick="onDoubleClick"
        />
      </div>
      <div ref="column" class="shrink-0" :style="{ width: `${besideWidth}px` }">
        <FilesCommentMargin :cards="marginCards" :container="container">
          <template #card="{ cardKey }">
            <FilesDiffComment v-for="item in itemsAt(cardKey)" :key="item.key" v-bind="bindings(item)" />
          </template>
        </FilesCommentMargin>
      </div>
    </template>
  </div>
</template>
