<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { documentLink, type DocumentLink } from '@core/documents/links'
import { agoText } from '@core/domain/preview'
import { plural } from '@core/domain/words'
import { nameOf } from '@core/views/fileTree'
import { renderDocument } from '~/lib/documentMarkdown'
import { shownReading } from '~/lib/documentReading'
import { shortcutKeys, type ShortcutId } from '~/lib/shortcuts'
import { revealInFinder } from '~/platform/tauri'

type MenuItem = DropdownMenuItem & { shortcut?: ShortcutId }

/** A document from the Documents folder, read: its bar, its contents, its title and its text. Full view brings its own bar. */
const props = defineProps<{ documentId: string; full: boolean }>()

defineSlots<{ bar?: (props: { menu: MenuItem[][] }) => unknown }>()

const documents = useDocuments()
const { select } = useWorkspace()
const { documentReading, contentTextSize, contentMaxWidth } = usePreferences()
const copy = useCopy()
const now = useNow(60_000)

const entry = computed(() => documents.documents.value.find(doc => doc.id === props.documentId) ?? null)
const content = computed(() => documents.contentOf(props.documentId))

const rendered = computed(() => {
  if (!entry.value || content.value.state !== 'ready') return null
  return renderDocument(content.value.text, entry.value.path)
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

const remove = () => void documents.remove(props.documentId)

/** Beside the list the contents take room from the text, so they wait for the button. */
const contentsOpen = ref(false)
const contentsShown = computed(() => props.full || contentsOpen.value)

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
    [{ label: 'Remove from Documents', icon: 'i-lucide-trash-2', onSelect: remove }],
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
    <slot name="bar" :menu="menu">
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

        <!-- Until the reading settings have their popover. -->
        <AppTooltip text="Reading settings">
          <UButton icon="i-lucide-a-large-small" variant="ghost" color="neutral" aria-label="Reading settings" />
        </AppTooltip>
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
      <UButton icon="i-lucide-trash-2" label="Remove from Documents" variant="soft" color="neutral" @click="remove" />
    </div>

    <div v-else class="flex flex-1 min-h-0">
      <DocumentsToc
        v-if="contentsShown && rendered"
        :title="title"
        :headings="rendered.headings"
        :scroller="scroller"
        class="w-52 shrink-0 overflow-y-auto px-4 pt-8 pb-12"
      />
      <div ref="scroller" class="flex-1 min-w-0 overflow-y-auto px-7 pt-8 pb-12" :style="readingStyle">
        <article v-if="rendered" class="reader-column mx-auto" @click="onClick">
          <h1 class="reader-title font-bold text-highlighted select-text">{{ title }}</h1>
          <p class="mt-2 mb-6 text-sm text-muted">{{ facts }}</p>
          <MarkdownBody :html="rendered.html" variant="document" />
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
.reader-column {
  max-width: var(--doc-width);
}
.reader-title {
  font-family: var(--doc-heading-font);
  font-size: calc(var(--doc-size) * 1.875);
  line-height: 1.25;
}
</style>
