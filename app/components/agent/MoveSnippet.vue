<script setup lang="ts">
import type { Move } from '@core/agents/parts'
import type { Region } from '@core/agents/regions'
import { pathWithLines } from '@core/domain/codeLocation'
import { parseDiffHunk, type DiffLine } from '@core/domain/diffHunk'
import { hunksBetween } from '@core/domain/diffSince'
import { filePatch } from '@core/domain/prFiles'
import { plural } from '@core/domain/words'
import { historyOf } from '~/composables/workspace/history'
import { renderLocally } from '~/lib/localMarkdown'

/** Code a part moved: where it arrived, with only the lines that changed on the way drawn, the rest folded. */
const props = defineProps<{ move: Move; repo: string }>()

/** A hunk of the move, after the lines above it that moved as they were. */
interface Block {
  foldedBefore: number
  patch: string
}

type Drawn =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'moved'; blocks: Block[]; foldedAfter: number; additions: number; deletions: number }

const drawn = ref<Drawn>({ kind: 'loading' })
const copy = useCopy()

/** The region's lines of its file. A final newline on each side, so a last line is compared as a line. */
async function linesOf(region: Region): Promise<string | null> {
  const text = await historyOf(props.repo).fileText(region.commit, region.path)
  if (text === null) return null

  return (
    text
      .split('\n')
      .slice(region.start - 1, region.end)
      .join('\n') + '\n'
  )
}

/** Old line numbers, which every hunk has: the moved-from side is never empty. */
const oldLinesOf = (lines: DiffLine[]) => lines.flatMap(line => (line.oldLine === null ? [] : [line.oldLine]))

function drawnOf(hunks: string): Drawn {
  const { from, to } = props.move
  const blocks: Block[] = []
  let nextLine = from.start
  let additions = 0
  let deletions = 0

  for (const hunk of hunks ? hunks.split(/\n(?=@@ )/) : []) {
    const lines = parseDiffHunk(hunk)
    const oldLines = oldLinesOf(lines)
    const first = oldLines[0] ?? nextLine

    blocks.push({
      foldedBefore: first - nextLine,
      patch: filePatch({ path: to.path, previousPath: null, status: 'modified', patch: hunk }),
    })
    nextLine = (oldLines.at(-1) ?? first) + 1
    additions += lines.filter(line => line.type === 'add').length
    deletions += lines.filter(line => line.type === 'del').length
  }

  return { kind: 'moved', blocks, foldedAfter: from.end + 1 - nextLine, additions, deletions }
}

async function load(): Promise<Drawn> {
  const { from, to } = props.move
  try {
    const [fromText, toText] = await Promise.all([linesOf(from), linesOf(to)])
    if (fromText === null || toText === null) return { kind: 'unavailable' }

    // Moved code is often re-indented, so only lines that changed beyond their whitespace are drawn.
    const starts = { old: from.start, new: to.start }
    return drawnOf(hunksBetween(fromText, toText, starts, { ignoreWhitespace: true }))
  } catch {
    // The checkout is gone, or the commit isn't served any more. There's nothing to draw either way.
    return { kind: 'unavailable' }
  }
}

/** What the code is read from. A move built again with the same values keeps the code it has. */
const source = computed(() => JSON.stringify([props.repo, props.move.from, props.move.to]))

watch(
  source,
  async key => {
    drawn.value = { kind: 'loading' }
    const loaded = await load()
    if (source.value === key) drawn.value = loaded
  },
  { immediate: true },
)

const toLines = computed(() => ({ start: props.move.to.start, end: props.move.to.end }))
const fromLines = computed(() => ({ start: props.move.from.start, end: props.move.from.end }))
const noteHtml = computed(() => (props.move.note ? renderLocally(props.move.note) : null))

const movedAsTheyWere = (count: number) => `${plural(count, 'line')} moved as they were`
const unchanged = computed(() => drawn.value.kind === 'moved' && drawn.value.blocks.length === 0)
// A move that changed nothing says so below, where +0 −0 would only be noise.
const stats = computed(() =>
  drawn.value.kind === 'moved' && !unchanged.value
    ? { additions: drawn.value.additions, deletions: drawn.value.deletions, changedFiles: 1 }
    : null,
)
const unchangedText = computed(() => movedAsTheyWere(toLines.value.end - toLines.value.start + 1))
</script>

<template>
  <div class="min-w-0 space-y-1.5">
    <!-- Narrow, where it came from goes below the path, so both stay readable. -->
    <div class="@container">
      <div
        class="flex items-center gap-2 text-sm text-muted @max-[30rem]:flex-col @max-[30rem]:items-start @max-[30rem]:gap-0.5"
      >
        <div class="flex min-w-0 max-w-full">
          <CodePath
            :path="move.to.path"
            :lines="toLines"
            @copy="copy(pathWithLines(move.to.path, toLines), 'path and lines')"
          />
        </div>
        <span class="shrink-0 @max-[30rem]:hidden">·</span>
        <span v-if="drawn.kind === 'unavailable'" class="min-w-0 truncate">Code not available</span>
        <span v-else class="flex min-w-0 items-center gap-2">
          <span class="shrink-0">Moved from</span>
          <span class="flex min-w-0 font-mono">
            <FilePath :path="move.from.path" :lines="fromLines" />
          </span>
          <PrStats :stats="stats" hide-files class="shrink-0" />
        </span>
      </div>
    </div>

    <!-- In a div, as markdown's own margins would undo the spacing around it. -->
    <div v-if="noteHtml">
      <MarkdownBody :html="noteHtml" variant="comment" />
    </div>

    <p v-if="unchanged" class="flex items-center gap-1.5 text-sm text-muted">
      <UIcon name="i-lucide-move-right" class="size-4 shrink-0" />
      <span>{{ unchangedText }}</span>
    </p>
    <div v-else-if="drawn.kind === 'moved'" class="move-code overflow-hidden rounded-md border border-default">
      <template v-for="(block, index) in drawn.blocks" :key="index">
        <!-- Looks like the diff's own separators. -->
        <p v-if="block.foldedBefore > 0" class="flex items-center gap-1.5 bg-elevated px-2 py-1 text-xs text-dimmed">
          <UIcon name="i-lucide-ellipsis" class="size-3.5 shrink-0" />
          <span>{{ movedAsTheyWere(block.foldedBefore) }}</span>
        </p>
        <CodeDiff label="Code that moved" :patch="block.patch" unified />
      </template>
      <p v-if="drawn.foldedAfter > 0" class="flex items-center gap-1.5 bg-elevated px-2 py-1 text-xs text-dimmed">
        <UIcon name="i-lucide-ellipsis" class="size-3.5 shrink-0" />
        <span>{{ movedAsTheyWere(drawn.foldedAfter) }}</span>
      </p>
    </div>
  </div>
</template>

<style scoped>
/* One frame around the hunks and the folds between them, rather than one around each hunk. */
/* Relies on CodeDiff's root being its bordered <figure>, which takes this component's scope id. */
.move-code > figure {
  border: 0;
  border-radius: 0;
}
</style>
