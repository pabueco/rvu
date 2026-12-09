import { approvalStage, DEFAULT_APPROVAL_RULES, type ApprovalStage } from '../domain/approval'
import type { ProgressTone } from '../domain/prProgress'
import { prState } from '../domain/prStatus'
import { defaultTitleParser } from '../domain/prTitle'
import { reviewers } from '../domain/reviewers'
import { deriveRole } from '../domain/roles'
import { leadingTone, memberTurns, turnBuckets, type Turn, type TurnBucket } from '../domain/stackTurn'
import { detectStacks, stackTitle } from '../domain/stacks'
import { mergeSnag, stackSteps, type SnagBelow, type Steps } from './prSteps'
import { sameLogin } from '../domain/threadState'
import type { Actor, DiffStats, Label, PullSnapshot, Viewer } from '../domain/types'
import { stackScopes, stackSignals, toSidebarPr, type SidebarInput, type SidebarPr, type StackSignals } from './sidebar'

export interface StackPr extends SidebarPr {
  /** Null while its status isn't known. */
  turn: Turn | null
  /** How far its approval goes, whoever wrote it. Null unless approved, and for a draft. */
  approval: ApprovalStage | null
  /** The PRs down its parent chain that aren't ready to merge. It can merge only along with them. */
  blockedBelow: number
  /** The nearest PR down its parent chain that conflicts or is a draft. Null when there's none. */
  snagBelow: SnagBelow | null
}

/** A whole stack, everyone's PRs together, as a stack page's PRs tab and the Overview show it. */
export interface StackView extends StackSignals {
  key: string
  repo: string
  title: string
  scopes: string[]
  /** The branch the stack goes into. */
  baseRef: string
  /** Top of the stack first. */
  members: StackPr[]
  /** Its turns, most relevant first. The first one is the stack's own. */
  buckets: TurnBucket[]
  tone: ProgressTone | null
  /** Who wrote its PRs, the viewer first. */
  authors: Actor[]
  /** The viewer has a part in at least one of its PRs. */
  involved: boolean
  needsYou: number
  /** Its review, checks and merge across all its PRs, whatever a filter shows. */
  steps: Steps
  /** Its PRs' changes added up, or null while none of them is known. */
  stats: DiffStats | null
  updatedAt: string
}

/** A PR before the facts that need its whole stack. */
type StackViewPr = Omit<StackPr, 'turn' | 'blockedBelow' | 'snagBelow'>

/**
 * A PR as a stack page's PRs tab and the Overview show it. With everyone's PRs together,
 * "Waiting for review" wouldn't say whose move it is, so it names who.
 */
export function toStackViewPr(
  s: PullSnapshot,
  {
    viewer,
    needsYou = () => 0,
    needsYouSince = () => null,
    titleParser = defaultTitleParser,
    reviewBots = [],
    requireAllApprovals = DEFAULT_APPROVAL_RULES.requireAllApprovals,
  }: SidebarInput,
  place?: { parentKey: string | null; branchDepth: number },
): StackViewPr {
  const ctx = {
    viewer,
    role: deriveRole(s, viewer),
    needsYou: needsYou(s.pr.key),
    needsYouSince: needsYouSince(s.pr.key),
    titleParser,
    reviewBots,
    requireAllApprovals,
    namesWaiting: true,
  }
  return {
    ...toSidebarPr(s, ctx, place),
    // GitHub won't merge a draft, however approved, so it doesn't count as ready.
    approval: prState(s.pr) === 'draft' ? null : approvalStage(s, reviewers(s, reviewBots).people, requireAllApprovals),
  }
}

export interface StackPosition {
  /** 1 is the bottom PR, counting up the stack's list, side branches included. */
  place: number
  /** The stack's PRs. */
  count: number
  /** The next PR towards the top, null at the top. */
  up: StackPr | null
  /** The next PR towards the base, null at the bottom. */
  down: StackPr | null
}

/** Where a PR sits in its stack, or null if it isn't one of its members. */
export function stackPosition(stack: Pick<StackView, 'members'>, prKey: string): StackPosition | null {
  const { members } = stack
  const index = members.findIndex(m => m.pr.key === prKey)
  if (index < 0) return null

  // Members come top first.
  return {
    place: members.length - index,
    count: members.length,
    up: members[index - 1] ?? null,
    down: members[index + 1] ?? null,
  }
}

/** The members with branchDepth 0, top first: the stack's main line. */
export function mainLine(stack: Pick<StackView, 'members'>): StackPr[] {
  return stack.members.filter(m => m.branchDepth === 0)
}

/** Every stack of one repo's open PRs. Takes the sidebar's input, so names and order match it. */
export function buildStackViews(input: SidebarInput): StackView[] {
  const { snapshots, viewer, stackName = () => null } = input
  const open = snapshots.filter(s => s.pr.status === 'open')
  const byKey = new Map(open.map(s => [s.pr.key, s]))

  return detectStacks(open).map(stack => {
    const prs = stack.members.map(m =>
      toStackViewPr(byKey.get(m.prKey)!, input, { parentKey: m.parentKey, branchDepth: m.branchDepth }),
    )
    const turns = memberTurns(prs)
    const blocked = blockedCounts(prs)
    const snags = snagsBelow(prs)
    const members: StackPr[] = prs.map(m => ({
      ...m,
      turn: turns.get(m.pr.key) ?? null,
      blockedBelow: blocked.get(m.pr.key) ?? 0,
      snagBelow: snags.get(m.pr.key) ?? null,
    }))
    return {
      key: stack.key,
      repo: stack.repo,
      title: stackName(stack.members.map(m => m.prKey)) ?? stackTitle(stack),
      scopes: stackScopes(members),
      baseRef: byKey.get(stack.rootPrKey)!.pr.baseRef,
      members,
      buckets: turnBuckets(members, turns),
      tone: leadingTone(members, turns),
      authors: authorsOf(members, viewer),
      involved: members.some(m => m.role !== 'other'),
      needsYou: members.reduce((n, m) => n + m.needsYou, 0),
      ...stackSignals(members),
      steps: stackSteps(members),
      stats: totalStats(members),
      updatedAt: members.reduce((latest, m) => (m.pr.updatedAt > latest ? m.pr.updatedAt : latest), ''),
    }
  })
}

/**
 * How many PRs down each one's parent chain aren't ready. One pass, bottom first,
 * as stacks can be thousands deep.
 */
function blockedCounts(prs: StackViewPr[]): Map<string, number> {
  const byKey = new Map(prs.map(m => [m.pr.key, m]))
  const counts = new Map<string, number>()
  // Members come top first, each after the PRs stacked on it, so reversed, each comes after its parent.
  for (const m of [...prs].reverse()) {
    const parent = m.parentKey ? byKey.get(m.parentKey) : undefined
    if (!parent) {
      counts.set(m.pr.key, 0)
      continue
    }
    const parentCount = counts.get(parent.pr.key) ?? 0
    counts.set(m.pr.key, parentCount + (parent.approval === 'ready' ? 0 : 1))
  }
  return counts
}

/** The nearest PR down each one's parent chain with a merge snag. One pass, bottom first, like `blockedCounts`. */
function snagsBelow(prs: StackViewPr[]): Map<string, SnagBelow | null> {
  const byKey = new Map(prs.map(m => [m.pr.key, m]))
  const below = new Map<string, SnagBelow | null>()
  for (const m of [...prs].reverse()) {
    const parent = m.parentKey ? byKey.get(m.parentKey) : undefined
    if (!parent) {
      below.set(m.pr.key, null)
      continue
    }
    const parentBelow = below.get(parent.pr.key) ?? null
    const snag = mergeSnag(parent.pr)
    below.set(m.pr.key, snag ? { number: parent.pr.number, snag, count: 1 + (parentBelow?.count ?? 0) } : parentBelow)
  }
  return below
}

function totalStats(members: StackPr[]): DiffStats | null {
  const known = members.flatMap(m => (m.pr.stats ? [m.pr.stats] : []))
  if (!known.length) return null
  return known.reduce((sum, s) => ({
    additions: sum.additions + s.additions,
    deletions: sum.deletions + s.deletions,
    changedFiles: sum.changedFiles + s.changedFiles,
  }))
}

function authorsOf(members: StackPr[], viewer: Viewer): Actor[] {
  const byLogin = new Map<string, Actor>()
  for (const { pr } of members) {
    if (pr.author) byLogin.set(pr.author.login.toLowerCase(), pr.author)
  }
  const isViewer = (a: Actor) => sameLogin(a.login, viewer.login)
  return [...byLogin.values()].sort((a, b) => Number(isViewer(b)) - Number(isViewer(a)))
}

/** Who wrote a stack's PRs as one line, the viewer as "You": "You, anna". */
export function authorNames(stack: StackView, viewer: Viewer | null): string {
  return stack.authors.map(a => (viewer && sameLogin(a.login, viewer.login) ? 'You' : a.login)).join(', ')
}

/**
 * Who wrote it, after "by", the viewer as "you": "by anna", "by you and lee", "by you and 2 others".
 * Null when the viewer wrote all of it, as rows don't name the viewer on their own.
 */
export function byAuthors(authors: Actor[], viewer: Viewer | null): string | null {
  const isViewer = (a: Actor) => !!viewer && sameLogin(a.login, viewer.login)
  if (authors.every(isViewer)) return null

  const [first, ...rest] = authors.map(a => (isViewer(a) ? 'you' : a.login))
  if (!rest.length) return `by ${first}`
  if (rest.length === 1) return `by ${first} and ${rest[0]}`
  return `by ${first} and ${rest.length} others`
}

export interface SharedFacts {
  /** The type every PR has, if they agree. */
  type: string | null
  /** Labels on every PR, in the first PR's order. */
  labels: Label[]
}

/** What every PR in a stack has, so a stack page can say it once instead of on every row. */
export function sharedFacts(members: Pick<StackPr, 'pr' | 'title'>[]): SharedFacts {
  const [first, ...rest] = members
  if (!first) return { type: null, labels: [] }

  const type = rest.every(m => m.title.type === first.title.type) ? first.title.type : null
  const labels = first.pr.labels.filter(label => rest.every(m => m.pr.labels.some(l => l.id === label.id)))
  return { type, labels }
}

/** One glyph in a stack's strip, or several in a row with the same status. */
export type StripMark = { kind: 'pr'; pr: StackPr } | { kind: 'run'; prs: StackPr[] }

export interface StripLayout {
  /** The main line, closest to trunk first. */
  main: StripMark[]
  /** Side branches, each drawn from the main-line PR it starts at. */
  branches: { parentKey: string; marks: StripMark[] }[]
}

/** This many PRs in a row with the same status become one counted mark. */
const RUN_LENGTH = 3

/**
 * A stack drawn left to right, trunk first. Runs always collapse, rather than only
 * when space runs out, so a strip keeps its shape whatever the width. The PR on
 * screen stays a mark of its own, so it can be marked.
 */
export function stripLayout(members: StackPr[], currentKey: string | null = null): StripLayout {
  const byKey = new Map(members.map(m => [m.pr.key, m]))
  // Members come top first, and every PR after the ones stacked on it, so reversed,
  // each PR comes after the one it's based on.
  const bottomFirst = [...members].reverse()

  /** The main-line PR a side branch starts from. */
  const attachOf = (m: StackPr): string => {
    let current = m
    while (current.branchDepth > 0 && current.parentKey && byKey.has(current.parentKey))
      current = byKey.get(current.parentKey)!
    return current.pr.key
  }
  const sides = new Map<string, StackPr[]>()
  for (const m of bottomFirst) {
    if (m.branchDepth === 0) continue
    const attach = attachOf(m)
    sides.set(attach, [...(sides.get(attach) ?? []), m])
  }

  /** PRs still loading never collapse either, so each keeps its own placeholder. */
  const runKey = (m: StackPr) => {
    if (m.pr.key === currentKey) return null
    if (!m.progress) return m.loaded ? 'none' : null
    // A run shows one glyph for all its PRs, and an approved PR's glyph has a check.
    return m.progress.approved ? `${m.progress.tone}:approved` : m.progress.tone
  }
  return {
    main: collapseRuns(
      bottomFirst.filter(m => m.branchDepth === 0),
      runKey,
    ),
    branches: [...sides].map(([parentKey, prs]) => ({ parentKey, marks: collapseRuns(prs, runKey) })),
  }
}

function collapseRuns(prs: StackPr[], runKey: (m: StackPr) => string | null): StripMark[] {
  const marks: StripMark[] = []
  let i = 0
  while (i < prs.length) {
    const key = runKey(prs[i]!)
    let end = i + 1
    while (key !== null && end < prs.length && runKey(prs[end]!) === key) end++
    if (end - i >= RUN_LENGTH) marks.push({ kind: 'run', prs: prs.slice(i, end) })
    else marks.push(...prs.slice(i, end).map(pr => ({ kind: 'pr' as const, pr })))
    i = end
  }
  return marks
}
