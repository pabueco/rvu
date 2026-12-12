<script setup lang="ts">
import { pathWithLines } from '@core/domain/codeLocation'
import { clipPatch, contextHunk, parseDiffHunk } from '@core/domain/diffHunk'
import { filePatch } from '@core/domain/prFiles'
import type { Region } from '@core/agents/regions'
import { historyOf } from '~/composables/workspace/history'

/** Lines of the file shown above and below code the PR didn't change. */
const CONTEXT_LINES = 2

const props = defineProps<{
  region: Region
  repo: string
  /** What the PR's changes are against, and the commit they end at. */
  base: string
  head: string
  /** Only the code, where its path shows already. */
  codeOnly?: boolean
}>()

type Snippet =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'changed'; hunk: string; additions: number; deletions: number }
  | { kind: 'unchanged'; hunk: string }

const snippet = ref<Snippet>({ kind: 'loading' })
const copy = useCopy()

async function changedSnippet(region: Region): Promise<Snippet> {
  const files = await historyOf(props.repo).diff(props.base, props.head)
  const patch = files.find(file => file.path === region.path)?.patch
  const side = region.at === 'head' ? 'new' : 'old'
  const hunk = patch ? clipPatch(patch, side, region.start, region.end) : null
  // Lines picked in the diff's expanded context are in no hunk.
  if (!hunk) return unchangedSnippet(region)

  const lines = parseDiffHunk(hunk)
  return {
    kind: 'changed',
    hunk,
    additions: lines.filter(line => line.type === 'add').length,
    deletions: lines.filter(line => line.type === 'del').length,
  }
}

async function unchangedSnippet(region: Region): Promise<Snippet> {
  const text = await historyOf(props.repo).fileText(region.commit, region.path)
  if (text === null) return { kind: 'unavailable' }

  // A final newline ends the last line, it doesn't start another.
  const lineCount = text.replace(/\n$/, '').split('\n').length
  const start = Math.max(1, region.start - CONTEXT_LINES)
  const end = Math.min(lineCount, region.end + CONTEXT_LINES)
  return { kind: 'unchanged', hunk: contextHunk(text, start, end) }
}

async function load(region: Region): Promise<Snippet> {
  try {
    return region.changed ? await changedSnippet(region) : await unchangedSnippet(region)
  } catch {
    // The checkout is gone, or the commit isn't served any more. There's nothing to draw either way.
    return { kind: 'unavailable' }
  }
}

/** What the code is read from. A region built again with the same values keeps the code it has. */
const source = computed(() => {
  const { path, at, commit, start, end, changed } = props.region
  return JSON.stringify([path, at, commit, start, end, changed, props.repo, props.base, props.head])
})

watch(
  source,
  async key => {
    snippet.value = { kind: 'loading' }
    const loaded = await load(props.region)
    if (source.value === key) snippet.value = loaded
  },
  { immediate: true },
)

const lines = computed(() => ({ start: props.region.start, end: props.region.end }))
const unchangedPatch = computed(() =>
  snippet.value.kind === 'unchanged'
    ? filePatch({ path: props.region.path, previousPath: null, status: 'modified', patch: snippet.value.hunk })
    : null,
)
const caption = computed(() => {
  if (snippet.value.kind === 'unavailable') return 'Code not available'
  return props.region.changed ? 'Changed in this PR' : `Not changed · ${props.region.role}`
})
const stats = computed(() =>
  snippet.value.kind === 'changed'
    ? { additions: snippet.value.additions, deletions: snippet.value.deletions, changedFiles: 1 }
    : null,
)
</script>

<template>
  <div class="min-w-0 space-y-1.5">
    <!-- Narrow, as beside a thread, what it is goes below the path, so both stay readable. -->
    <div v-if="!codeOnly" class="@container">
      <div
        class="flex items-center gap-2 text-sm text-muted @max-[30rem]:flex-col @max-[30rem]:items-start @max-[30rem]:gap-0.5"
      >
        <div class="flex min-w-0 max-w-full">
          <CodePath
            :path="region.path"
            :lines="lines"
            @copy="copy(pathWithLines(region.path, lines), 'path and lines')"
          />
        </div>
        <span class="shrink-0 @max-[30rem]:hidden">·</span>
        <span class="flex min-w-0 items-center gap-2">
          <span class="min-w-0 truncate @max-[30rem]:whitespace-normal">{{ caption }}</span>
          <PrStats :stats="stats" hide-files class="shrink-0" />
        </span>
      </div>
    </div>

    <DetailDiffHunk
      v-if="snippet.kind === 'changed'"
      label="Code the agent points at"
      :hunk="snippet.hunk"
      :path="region.path"
      :range="null"
      fold="start"
      unified
    />
    <CodeDiff
      v-else-if="unchangedPatch"
      label="Code the agent points at"
      :patch="unchangedPatch"
      :highlight="{ side: 'new', ...lines }"
      unified
    />
  </div>
</template>
