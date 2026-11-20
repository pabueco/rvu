import type { ProgressTone } from '../domain/prProgress'
import { defaultTitleParser } from '../domain/prTitle'
import { deriveRole } from '../domain/roles'
import { leadingTone, memberTurns, turnBuckets, TURN_ORDER, type Turn, type TurnBucket } from '../domain/stackTurn'
import { detectStacks, stackTitle } from '../domain/stacks'
import type { Actor, Viewer } from '../domain/types'
import { stackScopes, toSidebarPr, type SidebarInput, type SidebarPr } from './sidebar'

export interface StackPr extends SidebarPr {
  /** Null while its status isn't known. */
  turn: Turn | null
}

/** A whole stack, everyone's PRs together, as the Stack tab and a repo's Stacks page show it. */
export interface StackView {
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
  /** PRs with failing checks. */
  failing: number
  /** The viewer's PRs with conflicts. */
  conflicts: number
  updatedAt: string
}

/** Every stack of one repo's open PRs. Takes the sidebar's input, so names and order match it. */
export function buildStackViews({
  snapshots,
  viewer,
  needsYou = () => 0,
  titleParser = defaultTitleParser,
  stackName = () => null,
  reviewBots = [],
}: SidebarInput): StackView[] {
  const open = snapshots.filter(s => s.pr.status === 'open')
  const byKey = new Map(open.map(s => [s.pr.key, s]))

  return detectStacks(open.map(s => s.pr)).map((stack) => {
    const prs = stack.members.map((m) => {
      const s = byKey.get(m.prKey)!
      const ctx = { viewer, role: deriveRole(s, viewer), needsYou: needsYou(m.prKey), titleParser, reviewBots, namesWaiting: true }
      return toSidebarPr(s, ctx, { parentKey: m.parentKey, branchDepth: m.branchDepth })
    })
    const turns = memberTurns(prs)
    const members: StackPr[] = prs.map(m => ({ ...m, turn: turns.get(m.pr.key) ?? null }))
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
      failing: members.filter(m => m.pr.signals?.checks?.state === 'failure').length,
      conflicts: members.filter(m => m.conflicts).length,
      updatedAt: members.reduce((latest, m) => (m.pr.updatedAt > latest ? m.pr.updatedAt : latest), ''),
    }
  })
}

function authorsOf(members: StackPr[], viewer: Viewer): Actor[] {
  const byLogin = new Map<string, Actor>()
  for (const { pr } of members) {
    if (pr.author) byLogin.set(pr.author.login.toLowerCase(), pr.author)
  }
  const isViewer = (a: Actor) => a.login.toLowerCase() === viewer.login.toLowerCase()
  return [...byLogin.values()].sort((a, b) => Number(isViewer(b)) - Number(isViewer(a)))
}

/** One glyph in a stack's strip, or several in a row with the same status. */
export type StripMark = { kind: 'pr', pr: StackPr } | { kind: 'run', prs: StackPr[] }

export interface StripLayout {
  /** The main line, closest to trunk first. */
  main: StripMark[]
  /** Side branches, each drawn from the main-line PR it starts at. */
  branches: { parentKey: string, marks: StripMark[] }[]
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
    while (current.branchDepth > 0 && current.parentKey && byKey.has(current.parentKey)) current = byKey.get(current.parentKey)!
    return current.pr.key
  }
  const sides = new Map<string, StackPr[]>()
  for (const m of bottomFirst) {
    if (m.branchDepth === 0) continue
    const attach = attachOf(m)
    sides.set(attach, [...(sides.get(attach) ?? []), m])
  }

  /** PRs still loading never collapse either, so each keeps its own placeholder. */
  const runKey = (m: StackPr) => (m.pr.key === currentKey ? null : m.progress?.tone ?? (m.loaded ? 'none' : null))
  return {
    main: collapseRuns(bottomFirst.filter(m => m.branchDepth === 0), runKey),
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

export interface TurnGroup {
  turn: Turn
  stacks: StackView[]
}

/**
 * The stacks the viewer has a part in, by their most relevant turn, newest activity
 * first. One that isn't loaded yet waits with the others until it is.
 */
export function groupByTurn(stacks: StackView[]): TurnGroup[] {
  const involved = stacks
    .filter(s => s.involved)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return TURN_ORDER
    .map(turn => ({ turn, stacks: involved.filter(s => (s.buckets[0]?.turn ?? 'waiting') === turn) }))
    .filter(group => group.stacks.length)
}
