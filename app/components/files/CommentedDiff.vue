<script setup lang="ts">
import { awaitsYou } from '@core/agents/reports'
import type { FileChange } from '@core/domain/prFiles'
import type { CommentPlace, DiffSide, PullRequest } from '@core/domain/types'
import type { SideLines } from '@core/domain/codeLocation'
import { isCollapsed, settledOf } from '@core/views/commentCollapse'
import { commentItems, drawnComments, type CommentItem } from '@core/views/diffComments'
import type { DiffItem } from '@core/views/diffItems'
import { COMMENT_COLUMN, COMMENT_GAP, commentLayoutFor, MIN_CODE_WIDTH_BESIDE } from '~/lib/codeDisplay'
import type { LineMark } from '~/lib/diffMarks'

/** A file's diff with its threads, new comments and agents' items, at their lines or beside them. */
const props = defineProps<{
  /** Null for a stack's diff, which is no one PR's, so it takes no new comments. */
  pr: PullRequest | null
  file: FileChange
  patch: string
  /** The agents' items it has lines for. */
  agentItems: DiffItem[]
  loadContents?: () => Promise<{ old: string; new: string }>
  wholeFile?: boolean
  /**
   * The old side isn't GitHub's, as Local's merge base or a diff since the starting point, so its
   * line numbers can't take a comment. Threads on it go above the first hunk.
   */
  newSideOnly?: boolean
  /** What scrolls the diff, to bring lines into view. */
  scroller: HTMLElement | null
  /** A line to bring into view and tint, such as a search result's. */
  target?: { side: DiffSide; line: number } | null
}>()

const files = useFiles()
const { draftStatuses, newCommentsOn, startNewComment } = useDrafts()
const { codeDisplay } = usePreferences()
const attempt = useAttempt()

const commenting = computed(() => props.pr !== null && files.canCommentOn(props.file.path))
const drafts = computed(() => {
  const pr = props.pr
  if (!pr) return []

  return newCommentsOn(pr.key, props.file.path).filter(draft => files.showsPlace(props.file.path, draft.anchor.place))
})
const items = computed(() =>
  commentItems(
    {
      threads: files.threadsShownFor(props.file.path),
      items: props.agentItems,
      drafts: drafts.value,
    },
    // Only drafts are placed by the head, and there are none without a PR.
    { headOid: props.pr?.headOid ?? '', newSideOnly: props.newSideOnly },
  ),
)
const itemOf = computed(
  () => new Map<string, CommentItem>([...items.value.above, ...items.value.onLines].map(item => [item.key, item])),
)

const anchors = shallowRef(new Map<string, HTMLElement>())
/** Keys of what's on lines the diff didn't draw, such as lines only shown once expanded. */
const undrawn = ref(new Set<string>())
function onRendered(targets: Map<string, HTMLElement>) {
  anchors.value = targets
  undrawn.value = new Set(annotations.value.flatMap(({ key }) => (targets.has(key) ? [] : [key])))
}
const drawn = computed(() => drawnComments(items.value.onLines, undrawn.value))
const above = computed(() => [...items.value.above, ...drawn.value.above])
const atLines = computed(() => drawn.value.atLines)
/** The item at a key, as a list of none or one, for the slots that are given only a key. */
function itemsAt(key: string): CommentItem[] {
  const item = itemOf.value.get(key)
  return item ? [item] : []
}

const container = ref<HTMLElement | null>(null)
const width = useElementWidth(container)

/** Dragged like the reply pane, and never so wide that the layout would flip under the cursor. */
const {
  el: column,
  size: wantedColumn,
  onMouseDown,
  onTouchStart,
  onDoubleClick,
} = useResizable(
  'rvu-comments',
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

/** Whether what's on the lines needs the viewer. Null for a new comment, whose lines get no bar. */
function needsYou(item: CommentItem): boolean | null {
  switch (item.kind) {
    case 'thread':
      return item.thread.needsYou
    case 'agent':
      return awaitsYou(item.placed.item)
    case 'draft':
      return null
  }
}

const marks = computed(() =>
  atLines.value.flatMap((item): LineMark[] => {
    const needs = needsYou(item)
    return needs === null ? [] : [{ ...item.lines, tone: needs ? 'attention' : 'neutral' }]
  }),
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
  const target = props.target && { side: props.target.side, start: props.target.line, end: props.target.line }
  return (key && itemOf.value.get(key)?.lines) || target || null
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
const hasDraft = (item: CommentItem) => item.kind === 'thread' && draftStatuses.value.has(item.key)
const collapsed = (item: CommentItem) =>
  isCollapsed(settledOf(item), files.foldChoices.value.get(item.key), writing.value === item.key || hasDraft(item))

/** The new comment whose box takes the focus once it's there. */
const focusing = ref<string | null>(null)

async function startComment(place: CommentPlace) {
  const pr = props.pr
  if (!pr) return

  await attempt(
    async () => {
      focusing.value = await startNewComment(pr, props.file.path, place)
    },
    message => `Couldn’t start a comment: ${message}`,
  )
}

function onComment(lines: SideLines) {
  if (props.newSideOnly && lines.side === 'old') return
  void startComment({ subject: 'lines', ...lines, startSide: lines.side })
}

/**
 * A new comment opened from Drafts: once the diff has drawn it, the pane goes to its lines,
 * or to the top for one above the first hunk, and its box takes the cursor.
 */
watch(
  [files.revealRequest, itemOf, anchors],
  ([request, shown, targets]) => {
    const item = request && shown.get(request.key)
    if (!item) return
    const anchor = targets.get(item.key)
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
      data-file-diff
      class="min-w-0 flex-1"
      :label="`Changes in ${file.path}`"
      :patch="patch"
      :load-contents="loadContents"
      :whole-file="wholeFile"
      :annotations="annotations"
      :marks="marks"
      :highlight="highlight"
      :reveal="target"
      :commenting="commenting"
      @comment="onComment"
      @annotations-rendered="onRendered"
      @whole-file-shown="scrollTo"
      @revealed="scrollTo"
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
          class="h-full border-l border-default"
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
