import { statsOf, type FileChange } from '@core/domain/prFiles'
import type { DiffStats } from '@core/domain/types'
import { filePlaces, type PlacedPr } from '@core/views/stackFiles'
import { mainLine, type StackPr } from '@core/views/stacks'
import { errorText } from '~/lib/errorText'
import { usePreferences } from '../usePreferences'
import { useWorkspace } from '../useWorkspace'
import { useWindowFocus } from '../useWindowFocus'
import { historyOf } from '../workspace/history'
import type { Loaded } from './load'

// A stack's Files tab: its whole change along the main line, diffed in the repo's checkout.

/** The stack's whole change, and each main-line PR's own, read from the same checkout. */
interface StackDiff {
  /** Where the bottom PR parts from its base. */
  base: string
  /** The top PR's head. */
  head: string
  files: FileChange[]
  /** Each main-line PR's own diff, by PR key. */
  ownFiles: ReadonlyMap<string, FileChange[]>
}

interface StackFiles {
  /** The subject's key, `stack:<prKey>`. */
  key: string
  repo: string
  diff: Loaded<StackDiff>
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

/** The stack's files, once loaded for the stack on screen. None once its repo has no checkout to read them from. */
const shownStackFiles = computed(() => {
  const subject = stackSubject.value
  const loaded = stackFiles.value
  return subject && !needsCheckout.value && loaded?.key === subject.key ? loaded : null
})

/** The combined diff on screen, once it's in. */
export const stackDiff = computed(() => {
  const diff = shownStackFiles.value?.diff
  return diff?.status === 'ready' ? diff.value : null
})

/** The combined diff's files as the Files tab lists them. */
export const stackFileList = computed<Loaded<FileChange[]>>(() => {
  const diff = shownStackFiles.value?.diff
  if (!diff) return { status: 'loading' }
  return diff.status === 'ready' ? { status: 'ready', value: diff.value.files } : diff
})

/** The combined diff's files, additions and deletions, once it's in. */
export const stackStats = computed<DiffStats | null>(() => (stackDiff.value ? statsOf(stackDiff.value.files) : null))

const places = computed(() => {
  const subject = stackSubject.value
  const diff = stackDiff.value
  return subject && diff ? filePlaces(subject.stack, diff.ownFiles) : new Map<string, PlacedPr[]>()
})

/** The main-line PRs that changed the file, bottom first. None off a stack page. */
export const placesOf = (path: string): PlacedPr[] => places.value.get(path) ?? []

/** A PR's own change: from where it parts from its base to its head. */
async function ownDiff(repo: string, { pr }: StackPr): Promise<[string, FileChange[]]> {
  const history = historyOf(repo)
  const base = await history.mergeBase(pr.baseOid, pr.headOid)
  return [pr.key, await history.diff(base, pr.headOid)]
}

async function readStack(repo: string, line: StackPr[]): Promise<StackDiff> {
  // A stack's main line always holds its top, which is its first member.
  const top = line[0]!.pr
  const bottom = line.at(-1)!.pr
  const history = historyOf(repo)
  await history.ensure(line.flatMap(({ pr }) => [pr.baseOid, pr.headOid]))

  const base = await history.mergeBase(bottom.baseOid, top.headOid)
  const [files, own] = await Promise.all([
    history.diff(base, top.headOid),
    Promise.all(line.map(member => ownDiff(repo, member))),
  ])

  return { base, head: top.headOid, files, ownFiles: new Map(own) }
}

async function load(key: string, repo: string, line: StackPr[]) {
  const current = ++loadCount
  const diff = await readStack(repo, line).then(
    (value): Loaded<StackDiff> => ({ status: 'ready', value }),
    (e: unknown): Loaded<StackDiff> => ({ status: 'failed', error: errorText(e) }),
  )
  if (current === loadCount) stackFiles.value = { key, repo, diff }
}

/**
 * Loads the stack's files whenever its page is shown, on any tab, so the header's stats and the tab's
 * count show before the tab does. Again when the main line's heads or the checkout change, and when the
 * viewer comes back after a failure, as an offline fetch fails until then.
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

  watch(useWindowFocus(), focused => {
    const subject = stackSubject.value
    const loaded = stackFiles.value
    if (!focused || !subject || loaded?.key !== subject.key || loaded.diff.status !== 'failed') return

    void load(subject.key, subject.stack.repo, mainLine(subject.stack))
  })
}
