import { weakestTone, type PrProgress, type ProgressTone } from './prProgress'
import type { PrRole } from './roles'
import { plural } from './words'

/**
 * Whose move a PR in a stack is, from the viewer's side. Unlike its own status, this
 * takes the stack into account: a PR can only merge once everything under it has.
 */
export type Turn = 'yours' | 'merge' | 'waiting' | 'draft'

/** Most relevant first. A stack goes by the first of these any of its PRs has. */
export const TURN_ORDER: Turn[] = ['yours', 'merge', 'waiting', 'draft']

/** Merging is the viewer's move too, just a happy one. */
export const isYourMove = (turn: Turn | null | undefined) => turn === 'yours' || turn === 'merge'

export const TURN_LABELS: Record<Turn, string> = {
  yours: 'Your move',
  merge: 'Ready to merge',
  waiting: 'Waiting on others',
  draft: 'Drafts',
}

export interface TurnMember {
  pr: { key: string }
  parentKey: string | null
  role: PrRole
  progress: PrProgress | null
  /** Its details were fetched, so a missing status means there's nothing to say. */
  loaded: boolean
}

export type Turns = Map<string, Turn | null>

/** Each PR's turn, or null while its status isn't known. */
export function memberTurns(members: TurnMember[]): Turns {
  const byKey = new Map(members.map(m => [m.pr.key, m]))
  const turns: Turns = new Map()
  for (const member of members) {
    // Down from the nearest PR already worked out, as stacks can be thousands deep.
    const chain: TurnMember[] = []
    let current: TurnMember | undefined = member
    while (current && !turns.has(current.pr.key)) {
      chain.push(current)
      current = current.parentKey ? byKey.get(current.parentKey) : undefined
    }
    for (const m of chain.reverse()) {
      const parent = m.parentKey ? byKey.get(m.parentKey) : undefined
      turns.set(m.pr.key, ownTurn(m, !parent || turns.get(parent.pr.key) === 'merge'))
    }
  }
  return turns
}

function ownTurn(member: TurnMember, clearBelow: boolean): Turn | null {
  const tone = member.progress?.tone
  if (!tone) return member.loaded ? 'waiting' : null
  if (tone === 'draft') return 'draft'
  // Changes requested on the viewer's own PR wait for them to push.
  if (tone === 'action' || (tone === 'blocked' && member.role === 'mine')) return 'yours'
  if (tone === 'ready') return clearBelow ? 'merge' : 'waiting'
  return 'waiting'
}

/** One turn's PRs, said as briefly as a chip: a label and what it's about. */
export interface TurnBucket {
  turn: Turn
  label: string
  prKeys: string[]
  /** Who it's waiting for, when the label says so. */
  waitingFor: string | null
  /** When the longest-waiting of its PRs came to this, if any of them says. */
  since: string | null
}

/** The turns the stack's PRs are in, most relevant first. */
export function turnBuckets(members: TurnMember[], turns: Turns): TurnBucket[] {
  return TURN_ORDER.flatMap(turn => {
    const inTurn = members.filter(m => turns.get(m.pr.key) === turn)
    return inTurn.length ? [bucket(turn, inTurn)] : []
  })
}

function bucket(turn: Turn, members: TurnMember[]): TurnBucket {
  const base = {
    turn,
    prKeys: members.map(m => m.pr.key),
    waitingFor: null,
    since:
      members
        .flatMap(m => m.progress?.since ?? [])
        .sort()
        .at(0) ?? null,
  }
  switch (turn) {
    case 'yours':
      return { ...base, label: sharedLabel(members) ?? TURN_LABELS.yours }
    case 'merge':
      return { ...base, label: 'Can merge' }
    case 'waiting': {
      const waitingFor = waitingForList(members)
      if (waitingFor) return { ...base, label: 'Waiting for', waitingFor }
      return { ...base, label: sharedLabel(members) ?? 'Waiting' }
    }
    case 'draft':
      return { ...base, label: 'Draft' }
  }
}

/** The status the PRs all have, if they agree. */
function sharedLabel(members: TurnMember[]): string | undefined {
  const labels = new Set(members.map(m => m.progress?.label))
  return labels.size === 1 ? [...labels][0] : undefined
}

const peopleList = (people: string[]) =>
  people.length > 3 ? `${people.slice(0, 2).join(', ')} +${people.length - 2}` : people.join(', ')

/** Everyone the PRs wait for, and their checks when some wait only on those: "lucy · checks". */
function waitingForList(members: TurnMember[]): string | null {
  const people = [...new Set(members.flatMap(m => m.progress?.waitingOn ?? []))]
  const checks = members.some(m => m.progress?.waitingOnChecks)
  const parts = [...(people.length ? [peopleList(people)] : []), ...(checks ? ['checks'] : [])]
  return parts.length ? parts.join(' · ') : null
}

/**
 * A bucket as one line, for where a stack shows only its most relevant turn. It says
 * how many PRs rather than which, as the strip beside it shows where they are.
 */
export function turnHeadline({ turn, label, waitingFor, prKeys }: TurnBucket): string {
  const count = plural(prKeys.length, 'PR')
  switch (turn) {
    case 'yours':
      return `${label} on ${count}`
    case 'merge':
      return `${count} can merge now`
    case 'waiting':
      return waitingFor ? `Waiting for ${waitingFor}` : `${label} · ${count}`
    case 'draft':
      return prKeys.length === 1 ? 'Draft' : `${prKeys.length} drafts`
  }
}

/**
 * The tone that sums up these PRs: the least advanced one in their most relevant
 * turn. Null while any of them is unknown, as that one could be anywhere.
 */
export function leadingTone(members: TurnMember[], turns: Turns): ProgressTone | null {
  if (!members.length || members.some(m => turns.get(m.pr.key) == null)) return null
  const lead = TURN_ORDER.find(turn => members.some(m => turns.get(m.pr.key) === turn))
  return weakestTone(members.filter(m => turns.get(m.pr.key) === lead).map(m => m.progress?.tone ?? 'waiting'))
}
