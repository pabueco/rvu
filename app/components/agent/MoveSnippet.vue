<script setup lang="ts">
import type { Move } from '@core/agents/parts'
import type { Region } from '@core/agents/regions'
import { pathWithLines } from '@core/domain/codeLocation'
import { parseDiffHunk } from '@core/domain/diffHunk'
import { hunksBetween } from '@core/domain/diffSince'
import { filePatch } from '@core/domain/prFiles'
import { plural } from '@core/domain/words'
import { historyOf } from '~/composables/workspace/history'
import { renderLocally } from '~/lib/localMarkdown'

/** Code a part moved: where it arrived, with only the lines that changed on the way drawn, the rest folded. */
const props = defineProps<{ move: Move; repo: string }>()

type Drawn =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  /** `patch` is null for code that moved as it was. */
  | { kind: 'moved'; patch: string | null; additions: number; deletions: number }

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

/** The lines that changed on the way, as one patch: the diff draws the folds between its hunks itself. */
function drawnOf(hunks: string): Drawn {
  if (!hunks) return { kind: 'moved', patch: null, additions: 0, deletions: 0 }

  const lines = parseDiffHunk(hunks)
  return {
    kind: 'moved',
    patch: filePatch({ path: props.move.to.path, previousPath: null, status: 'modified', patch: hunks }),
    additions: lines.filter(line => line.type === 'add').length,
    deletions: lines.filter(line => line.type === 'del').length,
  }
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

const unchanged = computed(() => drawn.value.kind === 'moved' && drawn.value.patch === null)
// A move that changed nothing says so below, where +0 −0 would only be noise.
const stats = computed(() =>
  drawn.value.kind === 'moved' && !unchanged.value
    ? { additions: drawn.value.additions, deletions: drawn.value.deletions, changedFiles: 1 }
    : null,
)
const unchangedText = computed(
  () => `${plural(toLines.value.end - toLines.value.start + 1, 'line')} moved as they were`,
)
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
    <CodeDiff v-else-if="drawn.kind === 'moved' && drawn.patch" label="Code that moved" :patch="drawn.patch" unified />
  </div>
</template>
