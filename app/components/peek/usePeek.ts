import { commentAt, type CodeTarget, type LinkTarget, type PrReference } from '@core/domain/linkTargets'
import { makePrKey, type Commit, type ConvEvent, type PullSnapshot } from '@core/domain/types'
import { historyOf } from '~/composables/workspace/history'
import { services } from '~/composables/workspace/services'
import { snapshots } from '~/composables/workspace/state'
import { remembered } from '~/lib/remembered'

/** What the popover shows for a link. */
export type Peek =
  | { kind: 'loading' }
  | { kind: 'failed'; message: string }
  | { kind: 'pr'; snapshot: PullSnapshot }
  | { kind: 'comment'; snapshot: PullSnapshot; comment: ConvEvent }
  | { kind: 'commit'; repo: string; commit: Commit }
  /** `text` is the whole file, or null when the repo has no local checkout. */
  | { kind: 'code'; target: CodeTarget; text: string | null }

const FAILURES: Record<LinkTarget['kind'], string> = {
  pr: 'Couldn’t load this PR. It may be private or deleted.',
  comment: 'Couldn’t load this comment. It may be private or deleted.',
  commit: 'Couldn’t load this commit. It may be private or deleted.',
  code: 'Couldn’t read this code from the local checkout.',
}

const KEEP_MS = 5 * 60_000
const loadedPulls = new Map<string, Promise<PullSnapshot>>()
const loadedCommits = new Map<string, Promise<Commit>>()

/** What was asked for, or an error when it isn't there. */
function found<T>(answer: T | null): T {
  if (answer === null) throw new Error('Not found')
  return answer
}

/** The PR from GitHub. Not through the engine, which would follow it and keep it in the store. */
function loadPull({ repo, number }: PrReference): Promise<PullSnapshot> {
  async function read() {
    const { host } = services()
    const snapshot = found(await host.fetchPull(repo, number))
    if (snapshot.pr.status !== 'open') return snapshot

    const signals = await host.fetchSignals(snapshot.pr.nodeId)
    return { ...snapshot, pr: { ...snapshot.pr, signals } }
  }

  return remembered(loadedPulls, makePrKey(repo, number), read, KEEP_MS)
}

const storedPull = ({ repo, number }: PrReference) => snapshots.value.get(makePrKey(repo, number))

async function peekAtPr(reference: PrReference): Promise<Peek> {
  const stored = storedPull(reference)
  // One the sync only listed has no description or reviews yet.
  const wasRead = stored && stored.detailUpdatedAt !== null
  return { kind: 'pr', snapshot: wasRead ? stored : await loadPull(reference) }
}

async function peekAtComment(target: PrReference & { anchor: string }): Promise<Peek> {
  const stored = storedPull(target)
  const known = stored && commentAt(stored.events, target.anchor)
  if (known) return { kind: 'comment', snapshot: stored, comment: known }

  const snapshot = await loadPull(target)
  return { kind: 'comment', snapshot, comment: found(commentAt(snapshot.events, target.anchor)) }
}

async function peekAtCommit(repo: string, sha: string): Promise<Peek> {
  const read = async () => found(await services().host.fetchCommit(repo, sha))
  return { kind: 'commit', repo, commit: await remembered(loadedCommits, `${repo}@${sha}`, read, KEEP_MS) }
}

async function peekAtCode(target: CodeTarget): Promise<Peek> {
  const hasCheckout = Boolean(usePreferences().checkouts.value[target.repo])
  if (!hasCheckout) return { kind: 'code', target, text: null }
  return { kind: 'code', target, text: found(await historyOf(target.repo).fileText(target.sha, target.path)) }
}

function peekAt(target: LinkTarget): Promise<Peek> {
  switch (target.kind) {
    case 'pr':
      return peekAtPr(target)
    case 'comment':
      return peekAtComment(target)
    case 'commit':
      return peekAtCommit(target.repo, target.sha)
    case 'code':
      return peekAtCode(target)
  }
}

/**
 * What the hovered link points at, loaded when rvu doesn't have it. Once nothing is hovered, it keeps
 * the last one, which the closing popover still shows.
 */
export function usePeek(target: () => LinkTarget | null): Readonly<ShallowRef<Peek>> {
  const peek = shallowRef<Peek>({ kind: 'loading' })

  watch(
    target,
    async current => {
      if (!current) return

      peek.value = { kind: 'loading' }
      const answer = await peekAt(current).catch((): Peek => ({ kind: 'failed', message: FAILURES[current.kind] }))
      // Another link may be hovered by now.
      if (target() === current) peek.value = answer
    },
    { immediate: true },
  )

  return peek
}
