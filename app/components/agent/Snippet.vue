<script setup lang="ts">
import type { CodeLines } from '@core/agents/references'
import { fileLines, pathWithLines, type LineSpan, type SideLines } from '@core/domain/codeLocation'
import { contextHunk, parseDiffHunk } from '@core/domain/diffHunk'
import { codeAt, fileWith } from '~/composables/workspace/history'

/** More than these are cut off, with a button to show the rest. */
const VISIBLE_LINES = 40
/** Lines of the file shown above and below code the PR didn't change, where they fit. */
const CONTEXT_LINES = 2

const props = defineProps<{
  lines: CodeLines
  repo: string
  /** The commits the lines were read at: the PR's merge base, and its head. */
  base: string
  head: string
  /** Only the code as it is in the file, where its path shows already. */
  codeOnly?: boolean
}>()

type Snippet =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  /** `tinted` is null when everything drawn is pointed at. */
  | { kind: 'changed' | 'unchanged'; hunk: string; tinted: SideLines | null }

const snippet = ref<Snippet>({ kind: 'loading' })
const copy = useCopy()

function unchangedSnippet(text: string, { start, end }: CodeLines): Snippet {
  const last = Math.min(end, fileLines(text).length)
  const fitsContext = last - start + 1 + 2 * CONTEXT_LINES <= VISIBLE_LINES
  if (!fitsContext) return { kind: 'unchanged', hunk: contextHunk(text, start, last), tinted: null }

  const hunk = contextHunk(text, Math.max(1, start - CONTEXT_LINES), last + CONTEXT_LINES)
  return { kind: 'unchanged', hunk, tinted: { side: 'new', start, end: last } }
}

async function load(): Promise<Snippet> {
  const { repo, base, head, lines, codeOnly } = props
  const read = codeOnly ? fileWith : codeAt
  const code = await read(repo, { base, head }, lines)
  if (!code) return { kind: 'unavailable' }

  if (code.kind === 'diff') return { kind: 'changed', hunk: code.hunk, tinted: null }

  return unchangedSnippet(code.text, lines)
}

/** What the code is read from. Lines built again with the same values keep the code they have. */
const source = computed(() => {
  const { path, at, start, end } = props.lines
  return JSON.stringify([path, at, start, end, props.repo, props.base, props.head, props.codeOnly])
})

watch(
  source,
  async key => {
    snippet.value = { kind: 'loading' }
    const loaded = await load()
    if (source.value === key) snippet.value = loaded
  },
  { immediate: true },
)

const CAPTIONS = {
  loading: null,
  unavailable: 'Code not available',
  changed: 'Changed in this PR',
  unchanged: 'Not changed',
} as const

const caption = computed(() => CAPTIONS[snippet.value.kind])
const span = computed((): LineSpan => ({ start: props.lines.start, end: props.lines.end }))
const stats = computed(() => {
  if (snippet.value.kind !== 'changed') return null

  const changed = parseDiffHunk(snippet.value.hunk)
  return {
    additions: changed.filter(line => line.type === 'add').length,
    deletions: changed.filter(line => line.type === 'del').length,
    changedFiles: 1,
  }
})
</script>

<template>
  <div class="min-w-0 space-y-1.5">
    <!-- Narrow, as beside a thread, what it is goes below the path, so both stay readable. -->
    <div v-if="!codeOnly" class="@container">
      <div
        class="flex items-center gap-2 text-sm text-muted @max-[30rem]:flex-col @max-[30rem]:items-start @max-[30rem]:gap-0.5"
      >
        <div class="flex min-w-0 max-w-full">
          <CodePath :path="lines.path" :lines="span" @copy="copy(pathWithLines(lines.path, span), 'path and lines')" />
        </div>
        <template v-if="caption">
          <span class="shrink-0 @max-[30rem]:hidden">·</span>
          <span class="flex min-w-0 items-center gap-2">
            <span class="min-w-0 truncate @max-[30rem]:whitespace-normal">{{ caption }}</span>
            <PrStats :stats="stats" hide-files class="shrink-0" />
          </span>
        </template>
      </div>
    </div>

    <DetailDiffHunk
      v-if="snippet.kind === 'changed' || snippet.kind === 'unchanged'"
      label="Code the agent points at"
      :hunk="snippet.hunk"
      :path="lines.path"
      :range="snippet.tinted"
      fold="start"
      :visible-lines="VISIBLE_LINES"
      unified
    />
  </div>
</template>
