import { weakestTone, type PrProgress, type ProgressTone } from './prProgress'
import type { PrRole } from './roles'

/**
 * Whose move a PR in a stack is, from the viewer's side. Unlike its own status, this
 * takes the stack into account: a PR can only merge once everything under it has.
 */
export type Turn = 'yours' | 'merge' | 'waiting' | 'draft'

/** Most relevant first. A stack goes by the first of these any of its PRs has. */
export const TURN_ORDER: Turn[] = ['yours', 'merge', 'waiting', 'draft']

export const TURN_LABELS: Record<Turn, string> = {
  yours: 'Your move',
  merge: 'Ready to merge',
  waiting: 'Waiting on others',
  draft: 'Drafts',
}

export interface TurnMember {
  pr: { key: string, number: number }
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
  /** PR numbers, or who it's waiting for. */
  detail: string
  prKeys: string[]
}

/** The turns the stack's PRs are in, most relevant first. */
export function turnBuckets(members: TurnMember[], turns: Turns): TurnBucket[] {
  return TURN_ORDER.flatMap((turn) => {
    const inTurn = members.filter(m => turns.get(m.pr.key) === turn)
    return inTurn.length ? [bucket(turn, inTurn)] : []
  })
}

function bucket(turn: Turn, members: TurnMember[]): TurnBucket {
  const prKeys = members.map(m => m.pr.key)
  const refs = members.length > 2 ? `${members.length} PRs` : members.map(m => `#${m.pr.number}`).join(', ')
  switch (turn) {
    case 'yours':
      return { turn, prKeys, label: sharedLabel(members) ?? TURN_LABELS.yours, detail: refs }
    case 'merge':
      return { turn, prKeys, label: 'Can merge', detail: refs }
    case 'waiting': {
      const people = [...new Set(members.flatMap(m => m.progress?.waitingOn ?? []))]
      if (people.length) return { turn, prKeys, label: 'Waiting for', detail: peopleList(people) }
      return { turn, prKeys, label: sharedLabel(members) ?? 'Waiting', detail: refs }
    }
    case 'draft':
      return { turn, prKeys, label: 'Draft', detail: refs }
  }
}

/** The status the PRs all have, if they agree. */
function sharedLabel(members: TurnMember[]): string | undefined {
  const labels = new Set(members.map(m => m.progress?.label))
  return labels.size === 1 ? [...labels][0] : undefined
}

const peopleList = (people: string[]) =>
  people.length > 3 ? `${people.slice(0, 2).join(', ')} +${people.length - 2}` : people.join(', ')

/** A bucket as one line, for where a stack shows only its most relevant turn. */
export function turnHeadline({ turn, label, detail, prKeys }: TurnBucket): string {
  switch (turn) {
    case 'yours': return `${label} on ${detail}`
    case 'merge': return `${detail} can merge now`
    case 'waiting': return label === 'Waiting for' ? `Waiting for ${detail}` : `${label} · ${detail}`
    case 'draft': return prKeys.length === 1 ? 'Draft' : `${prKeys.length} drafts`
  }
}

/**
 * The tone that sums up these PRs: the least advanced one in their most relevant
 * turn. Null while any of them is unknown, as that one could be anywhere.
 */
export function leadingTone(members: TurnMember[], turns: Turns): ProgressTone | null {
  if (!members.length || members.some(m => turns.get(m.pr.key) == null)) return null
  const lead = TURN_ORDER.find(turn => members.some(m => turns.get(m.pr.key) === turn))
  return weakestTone(members
    .filter(m => turns.get(m.pr.key) === lead)
    .map(m => m.progress?.tone ?? 'waiting'))
}
