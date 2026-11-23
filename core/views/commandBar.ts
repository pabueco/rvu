import { deriveRole, ROLE_ORDER, type PrRole } from '../domain/roles'
import { makePrKey, type PullRequest, type PullSnapshot, type Viewer } from '../domain/types'

const GROUP_LIMIT = 20
const PEOPLE_LIMIT = 5

export interface CommandBarPr {
  pr: PullRequest
  role: PrRole
  /** What a search looks through, in lowercase. */
  haystack: string
}

export interface CommandBarPerson {
  login: string
  openCount: number
  prs: CommandBarPr[]
}

export interface CommandBarResults {
  people: CommandBarPerson[]
  involved: CommandBarPr[]
  other: CommandBarPr[]
  closed: CommandBarPr[]
}

export interface PrReference {
  repo: string
  number: number
}

const PR_REFERENCES = [
  /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/,
  /^https?:\/\/app\.graphite\.(?:com|dev)\/github\/pr\/([\w.-]+\/[\w.-]+)\/(\d+)/,
  /^([\w.-]+\/[\w.-]+)#(\d+)$/,
]

/** A GitHub or Graphite link to a PR, or "owner/name#123". */
export function parsePrReference(text: string): PrReference | null {
  const trimmed = text.trim()
  for (const pattern of PR_REFERENCES) {
    const match = trimmed.match(pattern)
    if (match) return { repo: match[1]!, number: Number(match[2]) }
  }
  return null
}

/** Everything that can be searched: open PRs first, then by role, newest first within those. */
export function commandBarPrs(snapshots: Iterable<PullSnapshot>, viewer: Viewer): CommandBarPr[] {
  const entries = [...snapshots].map((s): CommandBarPr => ({
    pr: s.pr,
    role: deriveRole(s, viewer),
    haystack: [s.pr.number, s.pr.title, s.pr.headRef, s.pr.author?.login, s.pr.repo].join(' ').toLowerCase(),
  }))
  const closedRank = (e: CommandBarPr) => (e.pr.status === 'open' ? 0 : 1)
  return entries.sort(
    (a, b) =>
      closedRank(a) - closedRank(b) ||
      ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) ||
      b.pr.updatedAt.localeCompare(a.pr.updatedAt),
  )
}

const tokensOf = (query: string) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map(token => token.replace(/^[#@]/, ''))

/** A number is usually a PR's id, so that outranks the same digits in a title or branch. */
function matchNumber(entries: CommandBarPr[], digits: string): CommandBarPr[] {
  const exact = entries.filter(e => String(e.pr.number) === digits)
  if (exact.length) return exact
  const isPrefix = (e: CommandBarPr) => String(e.pr.number).startsWith(digits)
  return [...entries.filter(isPrefix), ...entries.filter(e => !isPrefix(e) && e.haystack.includes(digits))]
}

function matchPrs(entries: CommandBarPr[], query: string): CommandBarPr[] {
  const reference = parsePrReference(query)
  if (reference) {
    const key = makePrKey(reference.repo, reference.number).toLowerCase()
    return entries.filter(e => e.pr.key.toLowerCase() === key)
  }
  const tokens = tokensOf(query)
  if (tokens.length === 1 && /^\d+$/.test(tokens[0]!)) return matchNumber(entries, tokens[0]!)
  return entries.filter(e => tokens.every(token => e.haystack.includes(token)))
}

function matchPeople(entries: CommandBarPr[], query: string): CommandBarPerson[] {
  const tokens = tokensOf(query)
  if (tokens.length !== 1 || parsePrReference(query)) return []
  const people = new Map<string, CommandBarPerson>()
  for (const entry of entries) {
    const login = entry.pr.author?.login
    if (!login?.toLowerCase().includes(tokens[0]!)) continue
    const person = people.get(login) ?? { login, openCount: 0, prs: [] }
    person.prs.push(entry)
    if (entry.pr.status === 'open') person.openCount++
    people.set(login, person)
  }
  return [...people.values()].sort((a, b) => b.openCount - a.openCount).slice(0, PEOPLE_LIMIT)
}

/** With nothing typed, just the PRs the viewer has a part in. */
export function searchCommandBar(entries: CommandBarPr[], query: string): CommandBarResults {
  const searching = query.trim() !== ''
  const matches = searching ? matchPrs(entries, query) : entries
  const pick = (test: (e: CommandBarPr) => boolean) => matches.filter(test).slice(0, GROUP_LIMIT)
  return {
    people: searching ? matchPeople(entries, query) : [],
    involved: pick(e => e.pr.status === 'open' && e.role !== 'other'),
    other: searching ? pick(e => e.pr.status === 'open' && e.role === 'other') : [],
    closed: searching ? pick(e => e.pr.status !== 'open') : [],
  }
}

/** Where to look for what isn't stored locally, such as an older merged PR. */
export function githubFallback(query: string, repos: string[]): { label: string; url: string } {
  const reference = parsePrReference(query)
  if (reference) {
    return {
      label: `Open ${makePrKey(reference.repo, reference.number)} on GitHub`,
      url: `https://github.com/${reference.repo}/pull/${reference.number}`,
    }
  }
  const text = query.trim()
  const search = ['is:pr', text, ...repos.map(repo => `repo:${repo}`)].join(' ')
  return {
    label: `Search GitHub for “${text}”`,
    url: `https://github.com/search?type=pullrequests&q=${encodeURIComponent(search)}`,
  }
}
