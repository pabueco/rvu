import { statsOf, type FileChange } from '@core/domain/prFiles'
import type { DiffStats } from '@core/domain/types'
import { filePlaces, type PlacedPr } from '@core/views/stackFiles'
import { mainLine, type StackPr } from '@core/views/stacks'
import { errorText } from '~/lib/errorText'
import { usePreferences } from '../usePreferences'
import { useWorkspace } from '../useWorkspace'
import { historyOf } from '../workspace/history'
import type { Loaded } from './load'

// A stack's Files tab: its whole change along the main line, diffed in the repo's checkout.

export interface StackFiles {
  /** The subject's key, `stack:<prKey>`. */
  key: string
  repo: string
  /** Where the bottom PR parts from its base. Empty when reading failed, which leaves no files to read it for. */
  base: string
  /** The top PR's head. */
  head: string
  combined: Loaded<FileChange[]>
  /** Each main-line PR's own diff, by PR key. */
  ownFiles: ReadonlyMap<string, FileChange[]>
}

export const stackFiles = shallowRef<StackFiles | null>(null)
/** Only the newest load may write, so a slow one for a stack left behind can't. */
let loadCount = 0

/** The stack page's subject, on any of its tabs. */
export const stackSubject = computed(() => {
  const subject = useWorkspace().currentSubject.value
  return subject?.kind === 'stack' ? subject : null
})

const checkoutOf = (repo: string): string | undefined => usePreferences().checkouts.value[repo]

/** On a stack page whose repo has no checkout, which the combined diff is read from. */
export const needsCheckout = computed(() => {
  const subject = stackSubject.value
  return Boolean(subject && !checkoutOf(subject.stack.repo))
})

/** The stack's files, once loaded for the stack on screen. */
export const shownStackFiles = computed(() => {
  const subject = stackSubject.value
  const loaded = stackFiles.value
  return subject && loaded?.key === subject.key ? loaded : null
})

/** The combined diff's files, additions and deletions, once it's in. */
export const stackStats = computed<DiffStats | null>(() => {
  const combined = shownStackFiles.value?.combined
  return combined?.status === 'ready' ? statsOf(combined.value) : null
})

const places = computed(() => {
  const subject = stackSubject.value
  const loaded = shownStackFiles.value
  return subject && loaded ? filePlaces(subject.stack, loaded.ownFiles) : new Map<string, PlacedPr[]>()
})

/** The main-line PRs that changed the file, bottom first. None off a stack page. */
export const placesOf = (path: string): PlacedPr[] => places.value.get(path) ?? []

/** A PR's own change: from where it parts from its base to its head. */
async function ownDiff(repo: string, { pr }: StackPr): Promise<[string, FileChange[]]> {
  const history = historyOf(repo)
  const base = await history.mergeBase(pr.baseOid, pr.headOid)
  return [pr.key, await history.diff(base, pr.headOid)]
}

async function readStack(key: string, repo: string, line: StackPr[]): Promise<StackFiles> {
  // A stack's main line always holds its top, which is its first member.
  const top = line[0]!.pr
  const bottom = line.at(-1)!.pr
  const history = historyOf(repo)
  await history.ensure(line.flatMap(({ pr }) => [pr.baseOid, pr.headOid]))

  const base = await history.mergeBase(bottom.baseOid, top.headOid)
  const [combined, own] = await Promise.all([
    history.diff(base, top.headOid),
    Promise.all(line.map(member => ownDiff(repo, member))),
  ])

  return {
    key,
    repo,
    base,
    head: top.headOid,
    combined: { status: 'ready', value: combined },
    ownFiles: new Map(own),
  }
}

async function load(key: string, repo: string, line: StackPr[]) {
  const current = ++loadCount
  const loaded = await readStack(key, repo, line).catch((e: unknown): StackFiles => ({
    key,
    repo,
    base: '',
    head: line[0]!.pr.headOid,
    combined: { status: 'failed', error: errorText(e) },
    ownFiles: new Map(),
  }))
  if (current === loadCount) stackFiles.value = loaded
}

/**
 * Loads the stack's files whenever its page is shown, on any tab, so the header's stats and the tab's
 * count show before the tab does. Again when the main line's heads or the checkout change.
 */
export function loadStackFilesOnScreen() {
  const loadKey = computed(() => {
    const subject = stackSubject.value
    const checkout = subject && checkoutOf(subject.stack.repo)
    if (!subject || !checkout) return null

    const heads = mainLine(subject.stack).map(({ pr }) => pr.headOid)
    return `${subject.key}@${heads.join()}@${checkout}`
  })

  watch(
    loadKey,
    key => {
      const subject = stackSubject.value
      if (key && subject) void load(subject.key, subject.stack.repo, mainLine(subject.stack))
    },
    { immediate: true },
  )
}
