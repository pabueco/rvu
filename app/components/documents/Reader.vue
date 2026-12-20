<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { changesToMark, sameWords } from '@core/documents/changes'
import { isGone, NEW_COMMENT_ID, type CommentPlace } from '@core/documents/comments'
import { documentLink, type DocumentLink } from '@core/documents/links'
import { agoText } from '@core/domain/preview'
import { plural } from '@core/domain/words'
import { nameOf } from '@core/views/fileTree'
import type { MarkedComment } from '~/lib/documentAnnotations'
import { renderDocument } from '~/lib/documentMarkdown'
import { shownReading } from '~/lib/documentReading'
import { shortcutKeys, type ShortcutId } from '~/lib/shortcuts'
import { revealInFinder } from '~/platform/tauri'

type MenuItem = DropdownMenuItem & { shortcut?: ShortcutId }

/** A document from the Documents folder, read: its bar, its contents, its title and its text. Full view brings its own bar. */
const props = defineProps<{ documentId: string; full: boolean }>()

/** `changes` is the number of changed passages, or null when the text is as it was sent. */
defineSlots<{ bar?: (props: { menu: MenuItem[][]; changes: number | null }) => unknown }>()

const documents = useDocuments()
const { commentsOf, removeWarningFor, resolvedCount, setShowResolved } = useDocumentComments()
const { draftOf } = useCommentWriting()
const { select } = useWorkspace()
const { documentReading, documentMarksHidden, setDocumentMarksHidden, contentTextSize, contentMaxWidth } =
  usePreferences()
const { confirm } = useAppDialogs()
const copy = useCopy()
const now = useNow(60_000)

const entry = computed(() => documents.findDocument(props.documentId))
const content = computed(() => documents.contentOf(props.documentId))

// On its own, so typing the comment doesn't render the document again.
const draftPlaces = computed(() => draftOf(props.documentId)?.places ?? null)

/** The comments with a card, and the places whose words are still there. */
const comments = computed<MarkedComment[]>(() => {
  if (content.value.state !== 'ready') return []

  const marked = (id: string, places: readonly CommentPlace[]) => ({
    id,
    places: places.filter(place => !isGone(place)),
  })

  const written = commentsOf(props.documentId).map(({ id, places }) => marked(id, places))
  return draftPlaces.value ? [...written, marked(NEW_COMMENT_ID, draftPlaces.value)] : written
})

/** Null when the text reads as it was sent, or nothing was sent yet. */
const changesSinceRound = computed(() => {
  const round = documents.lastRoundOf(props.documentId)
  if (!round || content.value.state !== 'ready' || sameWords(round.text, content.value.text)) return null

  return changesToMark(round.text, content.value.text)
})

// With the changes even while they're hidden, so showing them neither renders again nor moves the text.
const rendered = computed(() => {
  if (!entry.value || content.value.state !== 'ready') return null

  const { text } = content.value
  const marks = { comments: comments.value, changes: changesSinceRound.value ?? [] }
  return { text, ...renderDocument(text, entry.value.path, marks) }
})

const changes = computed(() => (changesSinceRound.value && rendered.value ? rendered.value.changes.passages : null))
const changedSections = computed(() => {
  const shown = documents.changesShown.value && !documentMarksHidden.value
  return new Set(shown ? rendered.value?.changes.sections : [])
})

const fileName = computed(() => (entry.value ? nameOf(entry.value.path) : ''))
const title = computed(() => rendered.value?.title ?? fileName.value)

/** "4 sections · edited 3m ago" */
const facts = computed(() => {
  if (!rendered.value || content.value.state !== 'ready') return ''

  const sections = rendered.value.headings.filter(heading => heading.depth === 2).length
  const edited = agoText(new Date(content.value.modifiedMs).toISOString(), now.value)
  return `${plural(sections, 'section')} · edited ${edited}`
})

const readingStyle = computed(() => {
  const reading = shownReading(documentReading.value, {
    contentTextSize: contentTextSize.value,
    contentMaxWidth: contentMaxWidth.value,
  })
  return {
    '--doc-size': `${reading.textSize}px`,
    '--doc-width': `${reading.maxWidth}px`,
    '--doc-leading': String(reading.lineSpacing),
    '--doc-font': reading.bodyFont,
    '--doc-heading-font': reading.headingFont,
  }
})

/** Comments the agent hasn't had yet, and one being written, are only here, so losing them is asked about. */
async function remove() {
  const { documentId } = props
  const warning = removeWarningFor(documentId)
  const question = { title: 'Remove this document?', confirm: 'Remove', color: 'error' } as const
  if (warning && !(await confirm({ ...question, description: warning }))) return

  await documents.remove(documentId)
}

/** Only in History, until it's added or commented on. */
const temporary = computed(() => entry.value?.added === false)
const removeLabel = computed(() => (temporary.value ? 'Remove from History' : 'Remove from Documents'))

const listItems = computed((): MenuItem[] => {
  const removeItem: MenuItem = { label: removeLabel.value, icon: 'i-lucide-trash-2', onSelect: () => void remove() }
  if (!temporary.value) return [removeItem]

  const addItem: MenuItem = {
    label: 'Add to Documents',
    icon: 'i-lucide-list-plus',
    onSelect: () => void documents.add(props.documentId),
  }
  return [addItem, removeItem]
})

// Beside the list the contents take room from the text, so they wait for the button.
const { contentsOpen } = documents
const contentsShown = computed(() => props.full || contentsOpen.value)

const commentItems = computed((): MenuItem[] => {
  const hidden = documentMarksHidden.value
  const marks: MenuItem = {
    label: hidden ? 'Show comments and changes' : 'Hide comments and changes',
    icon: hidden ? 'i-lucide-eye' : 'i-lucide-eye-off',
    shortcut: 'toggleDocumentMarks',
    onSelect: () => void setDocumentMarksHidden(!hidden),
  }
  if (resolvedCount(props.documentId) === 0) return [marks]

  const resolvedShown = entry.value?.showResolved ?? false
  return [
    marks,
    {
      label: resolvedShown ? 'Hide resolved comments' : 'Show resolved comments',
      icon: 'i-lucide-circle-check',
      onSelect: () => void setShowResolved(props.documentId, !resolvedShown),
    },
  ]
})

const menu = computed((): MenuItem[][] => {
  const path = entry.value?.path ?? ''
  return [
    [
      {
        label: 'Open in editor',
        icon: 'i-lucide-code',
        shortcut: 'openInEditor',
        onSelect: () => void documents.openInEditor(),
      },
      { label: 'Show in Finder', icon: 'i-lucide-folder-open', onSelect: () => void revealInFinder(path) },
      { label: 'Copy path', icon: 'i-lucide-copy', onSelect: () => void copy(path, 'path') },
    ],
    commentItems.value,
    listItems.value,
  ]
})

const scroller = ref<HTMLElement | null>(null)

/**
 * Links stay in the reader, apart from web links, which go on to the app's own handler for the browser.
 * That handler sends every other link to the browser too, so those stop here.
 */
function onClick(event: MouseEvent) {
  const link = (event.target as Element).closest('a[href]')
  if (!link || !entry.value) return

  const target = documentLink(link.getAttribute('href') ?? '', entry.value.path)
  if (target.kind === 'web') return

  event.preventDefault()
  event.stopPropagation()
  follow(target)
}

function follow(link: DocumentLink) {
  switch (link.kind) {
    case 'anchor':
      scroller.value?.querySelector(`#${CSS.escape(link.id)}`)?.scrollIntoView({ behavior: 'smooth' })
      return
    case 'document':
      void documents.open(link.path, props.full ? 'full' : 'beside')
      return
    case 'local':
      // Shown rather than opened, as an agent could have linked a script.
      void revealInFinder(link.path)
      return
  }
}
</script>

<template>
  <section v-if="entry" class="h-full min-h-0 flex flex-col min-w-0" aria-label="Document">
    <slot name="bar" :menu="menu" :changes="changes">
      <div class="flex min-h-11 items-center gap-2 border-b border-default px-4 py-1.5">
        <AppTooltip text="Contents">
          <UButton
            icon="i-lucide-list"
            variant="ghost"
            color="neutral"
            active-variant="soft"
            :active="contentsOpen"
            aria-label="Contents"
            :aria-pressed="contentsOpen"
            @click="contentsOpen = !contentsOpen"
          />
        </AppTooltip>
        <span class="min-w-0 flex-1 truncate font-mono text-sm text-toned">{{ fileName }}</span>

        <DocumentsBarActions :document-id="documentId" :changes="changes" :full="false" />
        <UButton
          icon="i-lucide-maximize-2"
          label="Full view"
          variant="soft"
          color="neutral"
          @click="select({ kind: 'document', id: documentId })"
        />
        <UDropdownMenu :items="menu" :content="{ align: 'end' }">
          <AppTooltip text="More">
            <UButton icon="i-lucide-ellipsis" variant="ghost" color="neutral" aria-label="More" />
          </AppTooltip>
          <template #item-trailing="{ item }">
            <ShortcutKeys v-if="item.shortcut" :keys="shortcutKeys(item.shortcut)" class="ms-4" />
          </template>
        </UDropdownMenu>
      </div>
    </slot>

    <div
      v-if="content.state === 'error'"
      class="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-sm"
    >
      <p class="text-default">{{ content.message }}</p>
      <p class="font-mono text-muted break-all select-text">{{ documents.shortPathOf(entry.path) }}</p>
      <UButton icon="i-lucide-trash-2" :label="removeLabel" variant="soft" color="neutral" @click="remove" />
    </div>

    <div v-else class="flex flex-1 min-h-0">
      <DocumentsToc
        v-if="contentsShown && rendered"
        :title="title"
        :headings="rendered.headings"
        :changed="changedSections"
        :scroller="scroller"
        class="w-1/4 max-w-fit shrink-0 overflow-x-hidden overflow-y-auto px-4 pt-8 pb-12"
      />
      <div
        ref="scroller"
        tabindex="-1"
        data-arrow-scroll
        class="flex-1 min-w-0 overflow-y-auto px-7 pt-8 pb-12 outline-none"
        :style="readingStyle"
      >
        <DocumentsCommentedText
          v-if="rendered"
          :document-id="documentId"
          :text="rendered.text"
          :html="rendered.html"
          :title="title"
          :facts="facts"
          :comments="comments"
          :change-bands="rendered.changes.bands"
          @click="onClick"
        />
      </div>
    </div>
  </section>
</template>
