<script setup lang="ts">
import type { DocumentHeading } from '~/lib/documentMarkdown'

/** The document's sections down its side, the one being read marked as the text scrolls, each a click away. */
const props = defineProps<{
  title: string
  headings: DocumentHeading[]
  scroller: HTMLElement | null
  /** The ids of the headings whose sections changed, null for what's before the first. */
  changed: ReadonlySet<string | null>
}>()

/**
 * A heading counts as passed once it's above a line near the top, below where a click on it scrolls it to. The
 * observed area reaches far above the top, so a heading crossing that line is seen whichever way it goes and
 * however far one scroll jumps.
 */
const READING_LINE = '100000px 0px -90% 0px'

/** The ids of the headings scrolled past the reading line. */
const passed = shallowRef(new Set<string>())

/** Scrolled to the end, where a short last section never reaches the reading line. */
const atEnd = ref(false)

/** Null while the title is still the part being read. */
const currentId = computed(() => {
  if (atEnd.value) return props.headings.at(-1)?.id ?? null
  return props.headings.findLast(heading => passed.value.has(heading.id))?.id ?? null
})

// After rendering, so the text's headings are on the page to observe.
watchPostEffect(onCleanup => {
  passed.value = new Set()
  atEnd.value = false
  const root = props.scroller
  if (!root) return

  // Scrolled at all, so a text that fits on screen keeps its title current.
  const onScroll = () => {
    atEnd.value = root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 1
  }
  root.addEventListener('scroll', onScroll, { passive: true })

  const observer = new IntersectionObserver(
    entries => {
      const next = new Set(passed.value)
      for (const entry of entries) {
        if (entry.isIntersecting) next.add(entry.target.id)
        else next.delete(entry.target.id)
      }
      passed.value = next
    },
    { root, rootMargin: READING_LINE },
  )
  for (const heading of props.headings) {
    const element = root.querySelector(`#${CSS.escape(heading.id)}`)
    if (element) observer.observe(element)
  }
  onCleanup(() => {
    observer.disconnect()
    root.removeEventListener('scroll', onScroll)
  })
})

// The title is right above the text, so one line of it is enough to find the top again.
const LAYOUT = {
  title: { indent: 'ps-2.5', text: 'truncate' },
  2: { indent: 'ps-5', text: 'break-words' },
  3: { indent: 'ps-8', text: 'break-words' },
} as const

const entries = computed(() => [
  { id: null, text: props.title, layout: LAYOUT.title },
  ...props.headings.map(heading => ({ id: heading.id, text: heading.text, layout: LAYOUT[heading.depth] })),
])

function entryClass(id: string | null) {
  return id === currentId.value ? 'list-item-selected text-highlighted' : 'text-muted hover:bg-elevated/50'
}

function go(id: string | null) {
  const root = props.scroller
  if (!root) return

  if (id === null) root.scrollTo({ top: 0, behavior: 'smooth' })
  else root.querySelector(`#${CSS.escape(id)}`)?.scrollIntoView({ behavior: 'smooth' })
}
</script>

<template>
  <nav class="flex flex-col gap-0.5" aria-label="Contents">
    <p class="mb-2 px-2.5 text-xs font-medium text-muted">Contents</p>
    <button
      v-for="entry in entries"
      :key="entry.id ?? 'title'"
      type="button"
      class="flex shrink-0 items-center gap-2 rounded-md py-1 pe-2 text-left text-sm"
      :class="[entry.layout.indent, entryClass(entry.id)]"
      :aria-current="entry.id === currentId ? 'location' : undefined"
      @click="go(entry.id)"
    >
      <span class="min-w-0 flex-1" :class="entry.layout.text">{{ entry.text }}</span>
      <span
        v-if="changed.has(entry.id)"
        class="size-1.5 shrink-0 rounded-full bg-warning"
        role="img"
        aria-label="Changed"
      />
    </button>
  </nav>
</template>
