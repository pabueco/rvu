import type { CodeLines } from '@core/agents/references'
import type { FileChange } from '@core/domain/prFiles'
import { placedItems, shownReferences, type DiffItem, type ShownReference } from '@core/views/diffItems'
import { mainLine } from '@core/views/stacks'
import { usePreferences } from '../usePreferences'
import { useReports } from '../useReports'
import { useWorkspace } from '../useWorkspace'
import { commitsOf, followLines, type Commits } from '../workspace/history'
import { localVersion, shown, source, state } from './load'
import { stackDiff, stackSubject } from './stack'

// Where the items agents marked to show in the diff are, in the version the Files tab shows.

interface VersionOnScreen {
  /** Changes with the commits compared. */
  key: string
  repo: string
  /** The PRs whose items it shows. */
  prKeys: string[]
  files: readonly FileChange[]
  commits: () => Promise<Commits>
  /** Whether its diff takes comments on removed lines. Only GitHub's does, as only its base is the PR's. */
  takesOldSide: boolean
}

function stackVersion(): VersionOnScreen | null {
  const subject = stackSubject.value
  const diff = stackDiff.value
  if (!subject || !diff) return null

  const { base, head, files } = diff
  return {
    key: `${subject.key}@${base}..${head}`,
    repo: subject.stack.repo,
    prKeys: mainLine(subject.stack).map(({ pr }) => pr.key),
    files,
    commits: () => Promise.resolve({ base, head }),
    takesOldSide: false,
  }
}

function prVersion(): VersionOnScreen | null {
  const pr = useWorkspace().currentPr.value
  const loaded = state.value
  // The loader may still hold another PR, or the head before a push.
  if (!pr || !loaded || loaded.prKey !== pr.key || loaded.headOid !== pr.headOid) return null

  const { repo, headOid } = pr
  const prKeys = [pr.key]
  if (source.value === 'remote' && loaded.remote.status === 'ready') {
    const files = loaded.remote.value
    return { key: `${pr.key}@${headOid}`, repo, prKeys, files, commits: () => commitsOf(pr), takesOldSide: true }
  }
  if (source.value === 'local' && localVersion.value) {
    const { mergeBase: base, tip: head, files } = localVersion.value
    const key = `${pr.key}@${base}..${head}`
    return { key, repo, prKeys, files, commits: () => Promise.resolve({ base, head }), takesOldSide: false }
  }
  // The difference compares two versions of the PR, not the PR with its base.
  return null
}

/** Null while there's none to place items in. */
const version = computed<VersionOnScreen | null>(() => {
  if (!shown.value) return null

  return stackSubject.value ? stackVersion() : prVersion()
})

const references = computed<ShownReference[]>(() => {
  const prKeys = version.value?.prKeys ?? []
  return shownReferences(useReports().items.value.filter(({ prKey }) => prKeys.includes(prKey)))
})

/** Where the marked lines are in one version, by the references' keys. Lines changed since aren't in it. */
const followed = shallowRef<{ versionKey: string; lines: ReadonlyMap<string, CodeLines> } | null>(null)

/** The items in the version on screen, before the Comments filter. */
export const allDiffItems = computed<DiffItem[]>(() => {
  const current = version.value
  if (!current) return []

  const isFollowed = followed.value?.versionKey === current.key
  const lines = isFollowed ? followed.value!.lines : new Map<string, CodeLines>()
  const placed = placedItems(references.value, lines, current.files)
  return current.takesOldSide ? placed : placed.filter(({ place }) => place.subject === 'file' || place.side === 'new')
})

async function linesIn({ repo, commits }: VersionOnScreen, marked: readonly ShownReference[]) {
  const found = await Promise.all(
    marked.map(async ({ key, item, reference }): Promise<[string, CodeLines][]> => {
      // Without the code it was read at, nothing says where its lines are now.
      if (reference.kind !== 'lines' || !item.code) return []

      const now = await followLines(repo, reference, item.code, commits)
      return now.kind === 'lines' ? [[key, now]] : []
    }),
  )
  return new Map(found.flat())
}

/** Follows the marked lines to the version on screen, again whenever it, the references or their code change. */
export function followItemsOnScreen() {
  const followKey = computed(() => {
    const current = version.value
    if (!current) return null

    const checkout = usePreferences().checkouts.value[current.repo]
    const read = references.value.map(({ key, item, reference }) => [key, reference, item.code])
    return JSON.stringify([current.key, checkout, read])
  })

  watch(
    followKey,
    async (_, __, onCleanup) => {
      const superseded = new AbortController()
      onCleanup(() => superseded.abort())

      const current = version.value
      if (!current) return

      const lines = await linesIn(current, references.value)
      if (!superseded.signal.aborted) followed.value = { versionKey: current.key, lines }
    },
    { immediate: true },
  )
}
