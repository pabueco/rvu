import { computed, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { BASE_CHANGES_NOTE, diffSince, fileVersions, sinceFile, type FileVersions } from '@core/domain/diffSince'
import type { FileChange } from '@core/domain/prFiles'
import { changedSince, notComparedNote, unchangedNote, unreadNote } from '@core/views/filesSince'
import { EMPTY_BLOB } from '~/platform/tauri'
import { useFiles } from './useFiles'
import { usePrSummary } from './usePrSummary'
import { useStartingPoint } from './useStartingPoint'
import { useWorkspace } from './useWorkspace'
import { historyOf } from './workspace/history'

type DiffShown =
  /** Only what changed since the starting point, with a note when base changes may show. */
  | { kind: 'since'; file: FileChange; loadContents: () => Promise<{ old: string; new: string }>; note: string | null }
  /** The PR's whole change, and why. */
  | { kind: 'whole'; note: string }
  | { kind: 'loading' }

/** A since-diff to read: the file, where each version of it is, and what the read is keyed by. */
interface SinceRead {
  kind: 'read'
  key: string
  repo: string
  file: FileChange
  versions: FileVersions
}

// One object, so a read that's still out doesn't read as a new value.
const LOADING: DiffShown = { kind: 'loading' }

/** The selected file's diff since the starting point, on Remote. Null where today's diff shows instead. */
export function useDiffSince(file: MaybeRefOrGetter<FileChange | null>) {
  const { changes } = usePrSummary()
  const { source } = useFiles()
  const { currentSubject: subject } = useWorkspace()
  const { choice, words, point } = useStartingPoint()

  const planned = computed<DiffShown | SinceRead | null>(() => {
    const shownFile = toValue(file)
    const current = subject.value
    const compared = changes.value
    const from = point.value
    if (!shownFile || !current || source.value !== 'remote') return null
    // A binary file has no lines to compare, and All changes compares nothing.
    if (shownFile.patch === null || !compared || from.kind === 'all') return null

    if (compared.kind === 'loading') return LOADING
    if (compared.kind !== 'ready') return { kind: 'whole', note: notComparedNote(choice.value, words.value, compared) }
    if (!changedSince(compared)?.has(shownFile.path)) return unchanged()

    const { pr } = current.snapshot
    const { older, newer } = compared.changes
    const versions = fileVersions(shownFile.path, older, newer, { from: from.head, to: pr.headOid })
    // The older side didn't change it, so all of its change is since then.
    if (!versions) return null

    const key = `${current.key}@${from.head}@${pr.headOid}@${shownFile.path}`
    return { kind: 'read', key, repo: pr.repo, file: shownFile, versions }
  })

  const read = shallowRef<{ key: string; shown: DiffShown } | null>(null)
  const readKey = computed(() => (planned.value?.kind === 'read' ? planned.value.key : null))

  watch(
    readKey,
    async (key, _previous, onCleanup) => {
      const wanted = planned.value
      if (!key || wanted?.kind !== 'read') return

      const superseded = new AbortController()
      onCleanup(() => superseded.abort())

      const shown = await readSince(wanted).catch((error: unknown): DiffShown => ({
        kind: 'whole',
        note: unreadNote(choice.value, words.value, error instanceof Error ? error.message : String(error)),
      }))
      if (!superseded.signal.aborted) read.value = { key, shown }
    },
    { immediate: true },
  )

  const shown = computed<DiffShown | null>(() => {
    const plan = planned.value
    if (plan?.kind !== 'read') return plan

    return read.value?.key === plan.key ? read.value.shown : LOADING
  })

  /** What it says when the diff since is the same as no change at all. */
  function unchanged(): DiffShown {
    return { kind: 'whole', note: unchangedNote(choice.value, words.value) }
  }

  /** Reads the versions and diffs them: the old head's changes laid onto the new base, against the new head. */
  async function readSince({ repo, file: changed, versions }: SinceRead): Promise<DiffShown> {
    const history = historyOf(repo)

    // Reading the heads fetches them first. The bases are in the checkout from comparing.
    const [oldHead, newHead] = await Promise.all([textAt(history, versions.oldHead), textAt(history, versions.newHead)])
    const merged = await history.mergeFile(
      versions.newBase ?? EMPTY_BLOB,
      versions.oldBase ?? EMPTY_BLOB,
      versions.oldHead ?? EMPTY_BLOB,
    )
    if (!merged) throw new Error('git couldn’t lay the earlier changes onto the new base')

    const since = diffSince({ merged: merged.conflicts > 0 ? null : merged.text, oldHead, newHead })
    const sinceChange = sinceFile(changed, since)
    if (!sinceChange) return unchanged()

    const contents = { old: since.old, new: since.new }
    return {
      kind: 'since',
      file: sinceChange,
      loadContents: () => Promise.resolve(contents),
      note: since.kind === 'plain' ? BASE_CHANGES_NOTE : null,
    }
  }

  return { shown }
}

/** The text of a `<commit>:<path>` version, empty where the version has no file. */
async function textAt(history: ReturnType<typeof historyOf>, version: string | null): Promise<string> {
  if (version === null) return ''

  const at = version.indexOf(':')
  const commit = version.slice(0, at)
  const path = version.slice(at + 1)
  const text = await history.fileText(commit, path)
  if (text === null) throw new Error(`git couldn’t read ${path} at ${commit.slice(0, 7)}`)
  return text
}
