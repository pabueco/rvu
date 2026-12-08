import type { ProgressTone } from '../domain/prProgress'
import type { PrRole } from '../domain/roles'
import { sameLogin, type StatePolicy } from '../domain/threadState'
import type { LocalState } from '../domain/threadView'
import type { Actor, PullSnapshot, Viewer } from '../domain/types'
import {
  byTime,
  isPrRecord,
  lineCategory,
  prEvents,
  prLines,
  type ActivityCategory,
  type ActivityEvent,
  type ActivityLine,
  type StackSpan,
} from './activityLines'
import { countAuthors, isBot, isOtherPerson, type AuthorCounts } from './diffComments'
import { matchesRole, type RoleCounts, type RoleFilter } from './roleFilter'
import type { StackLookup } from './threadViews'

// The Activity page: many PRs' lines by day, filtered, in entries, with "You were here".

/** Who did it, as in the Files tab's Comments menu. */
export type PeopleFilter = { kind: 'person'; login: string } | { kind: 'people' } | { kind: 'bots' }

export interface ActivityFilters {
  /** Null for every repo. */
  repo: string | null
  role: RoleFilter
  people: PeopleFilter | null
  /** Empty for everything. */
  categories: ActivityCategory[]
}

/** An open stack, as stack view has it (`stackContaining`): its key, title and PRs top first, and its tone. */
export interface ActivityStack extends StackLookup {
  tone: ProgressTone | null
}

/** What the page narrows to, once the selection's PR key is looked up. */
export type FollowedSubject = { kind: 'pr'; prKey: string } | { kind: 'stack'; stack: ActivityStack }

export interface ActivityInput {
  snapshots: PullSnapshot[]
  stackOf: (prKey: string) => ActivityStack | null
  roleOf: (prKey: string) => PrRole
  viewer: Viewer
  local: LocalState
  policy: StatePolicy
  filters: ActivityFilters
  follow: FollowedSubject | null
  /** An IANA name, the Mac's. */
  timeZone: string
  now: Date
  /** Days with activity added by "Show <day>", beyond the one the page opens with. */
  earlierDays: number
  /** When the viewer last read the page. */
  seenAt: string | null
}

export interface ActivityEntry {
  key: string
  subject: { kind: 'pr'; prKey: string } | { kind: 'stack'; stack: ActivityStack; prKeys: string[] }
  /** One, but in a stack entry of several PRs, which has one per PR. Newest first, like the entries and days. */
  sections: ActivitySection[]
}

/** Lines on one PR in an entry, or one line on several. */
export interface ActivitySection {
  key: string
  /** The PR and its place, for a heading, in a stack entry of several PRs. Null where the entry's title says it. */
  pr: { prKey: string; place: number } | null
  /** Newest first. */
  lines: ActivityLine[]
}

export interface ActivityDay {
  /** "2026-12-03", in the time zone. */
  date: string
  /** "Today", "Yesterday", or the weekday. */
  name: string
  /** "Dec 3". */
  label: string
  /** Newest first. */
  entries: ActivityEntry[]
  /** The index of the entry "You were here" sits above, when it's in this day. */
  seenBefore: number | null
}

export interface ActivityPage {
  days: ActivityDay[]
  /** The next earlier day with activity, for "Show Thursday". Null when following. */
  earlier: { name: string } | null
  /** What the page ends with when nothing earlier is left. */
  end: 'twoWeeks' | 'prStart' | null
  /** Entries in the days shown, per role. Null while following, which hides the role filter. */
  roleCounts: RoleCounts | null
  /** Lines in the days shown per person, before the People filter, as the Files tab's Comments menu counts comments. */
  people: AuthorCounts
}

const ACTIVITY_DAYS = 14
const STACK_JOIN_WINDOW_MS = 10 * 60_000

/** Today, the first day the page reaches back to, and the day of a time, all in the viewer's time zone. */
interface Calendar {
  today: string
  start: string
  dayOf: (at: string) => string
}

/** An event with the day it's listed under. */
interface DatedEvent {
  date: string
  event: ActivityEvent
}

/** A line with the day it's listed under. */
interface DatedLine {
  date: string
  line: ActivityLine
}

export function buildActivity(input: ActivityInput): ActivityPage {
  const calendar = calendarOf(input)
  const snapshots = snapshotsInScope(input)
  const dated = datedLines(snapshots, input.filters.people, input, calendar)
  const byDay = linesByDay(dated, input, input.filters.role)

  const { dates, earlier, end } = shownDays([...byDay.keys()], input, calendar.today)
  const days = dates.map(date => activityDay(date, entriesOf(byDay.get(date) ?? [], input), calendar.today))

  // The People menu counts what each of its picks would show, so it counts before the People filter.
  const everyoneByDay =
    input.filters.people === null
      ? byDay
      : linesByDay(datedLines(snapshots, null, input, calendar), input, input.filters.role)
  const everyonesLines = dates.flatMap(date => everyoneByDay.get(date) ?? [])

  return {
    days: markSeen(days, input.seenAt),
    earlier,
    end,
    roleCounts: input.follow ? null : countRoles(dated, dates, input),
    people: countPeople(everyonesLines, input),
  }
}

// Days

const DAY_MS = 24 * 60 * 60_000

/** Formats a day key, which stands for midnight UTC, with these options. */
const dayFormat = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' })
  return (date: string) => format.format(new Date(`${date}T00:00:00Z`))
}

const weekday = dayFormat({ weekday: 'long' })
const dayLabel = dayFormat({ month: 'short', day: 'numeric' })

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)

/** The `YYYY-MM-DD` day of a time in the time zone. */
function dayKeyIn(timeZone: string): (at: string) => string {
  const format = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  return at => {
    const parts = new Map(format.formatToParts(new Date(at)).map(part => [part.type, part.value]))
    return `${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`
  }
}

function calendarOf(input: ActivityInput): Calendar {
  const dayOf = dayKeyIn(input.timeZone)
  const today = dayOf(input.now.toISOString())
  return { today, start: rangeStart(input, today, dayOf), dayOf }
}

/** Two weeks back, or while following, the day the PR or the stack's oldest open PR was opened. */
function rangeStart({ follow, snapshots }: ActivityInput, today: string, dayOf: (at: string) => string): string {
  if (!follow) return addDays(today, 1 - ACTIVITY_DAYS)

  const prKeys = follow.kind === 'pr' ? [follow.prKey] : follow.stack.prKeys
  const opened = snapshots.filter(s => prKeys.includes(s.pr.key)).map(s => s.pr.createdAt)
  if (opened.length === 0) return today

  const earliest = opened.reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a))
  return dayOf(earliest)
}

function dayName(date: string, today: string): string {
  if (date === today) return 'Today'
  if (date === addDays(today, -1)) return 'Yesterday'
  return weekday(date)
}

interface ShownDays {
  dates: string[]
  earlier: ActivityPage['earlier']
  end: ActivityPage['end']
}

/** Today, then the days with activity the page reaches: all of them while following, else as many as asked for. */
function shownDays(active: string[], { follow, earlierDays }: ActivityInput, today: string): ShownDays {
  const before = active.filter(date => date < today).sort((a, b) => b.localeCompare(a))
  if (follow) return { dates: [today, ...before], earlier: null, end: follow.kind === 'pr' ? 'prStart' : null }

  const count = 1 + earlierDays
  const next = before[count]
  return {
    dates: [today, ...before.slice(0, count)],
    earlier: next ? { name: dayName(next, today) } : null,
    end: next ? null : 'twoWeeks',
  }
}

function activityDay(date: string, entries: ActivityEntry[], today: string): ActivityDay {
  return { date, name: dayName(date, today), label: dayLabel(date), entries, seenBefore: null }
}

// Events and lines

/** The read PRs the page covers, before the role filter, which the role counts vary. */
function snapshotsInScope({ snapshots, follow, filters }: ActivityInput): PullSnapshot[] {
  const read = snapshots.filter(s => s.detailUpdatedAt !== null)
  if (follow?.kind === 'pr') return read.filter(s => s.pr.key === follow.prKey)
  if (follow?.kind === 'stack') return read.filter(s => follow.stack.prKeys.includes(s.pr.key))
  return filters.repo === null ? read : read.filter(s => s.pr.repo === filters.repo)
}

/** Each PR's lines in range by who did them, formed a day at a time. */
function datedLines(
  snapshots: PullSnapshot[],
  people: PeopleFilter | null,
  input: ActivityInput,
  { start, dayOf }: Calendar,
): DatedLine[] {
  // A time zone moves a time's day by less than one, so nothing listed before this is in range.
  const cutoff = Date.parse(`${start}T00:00:00Z`) - DAY_MS

  return snapshots.flatMap(s => {
    const events = datedEvents(prEvents(s, input.policy), dayOf, cutoff)
      .filter(({ date }) => date >= start)
      .filter(({ event }) => matchesPeople(event.actor, people, input))

    return [...groupByDate(events, ({ event }) => event)].flatMap(([date, dayEvents]) =>
      prLines(s, dayEvents, input).map(line => ({ date, line })),
    )
  })
}

/**
 * Each event's day, for those listed from `cutoff` on, which skips finding the day of all the
 * rest. A review's comments take the review's, as they can be written the day before it's sent.
 */
function datedEvents(events: ActivityEvent[], dayOf: (at: string) => string, cutoff: number): DatedEvent[] {
  const reviewTimes = new Map(events.filter(event => event.kind === 'review').map(event => [event.id, event.at]))

  return events.flatMap(event => {
    const reviewAt = isPrRecord(event) || !event.reviewId ? undefined : reviewTimes.get(event.reviewId)
    const listedAt = reviewAt ?? event.at
    return Date.parse(listedAt) < cutoff ? [] : [{ date: dayOf(listedAt), event }]
  })
}

function groupByDate<T extends { date: string }, V>(items: T[], valueOf: (item: T) => V): Map<string, V[]> {
  const byDate = new Map<string, V[]>()
  for (const item of items) {
    const day = byDate.get(item.date)
    if (day) day.push(valueOf(item))
    else byDate.set(item.date, [valueOf(item)])
  }
  return byDate
}

function matchesPeople(actor: Actor | null, people: PeopleFilter | null, { viewer, policy }: ActivityInput): boolean {
  if (people === null) return true
  // A deleted account is no one to pick.
  if (actor === null) return false

  switch (people.kind) {
    case 'person':
      return sameLogin(actor.login, people.login)
    case 'people':
      return isOtherPerson(actor, { countedBots: policy.countedBots, viewerLogin: viewer.login })
    case 'bots':
      return isBot(actor, policy.countedBots)
  }
}

/** The lines of one role, with what was done to several PRs of a stack joined and the What filter applied, by day. */
function linesByDay(dated: DatedLine[], input: ActivityInput, role: RoleFilter): Map<string, ActivityLine[]> {
  // Following hides the role filter.
  const ofRole = input.follow ? dated : dated.filter(({ line }) => matchesRole(role, input.roleOf(line.prKey)))
  const { categories } = input.filters
  const shown = joinStackLines(ofRole, input.stackOf).filter(
    ({ line }) => categories.length === 0 || categories.includes(lineCategory(line)),
  )
  return groupByDate(shown, ({ line }) => line)
}

// The same done to several PRs of a stack

/** Only pushes and review requests join. */
type JoinableLine = Extract<ActivityLine, { kind: 'push' | 'request' }>

const isJoinable = (line: ActivityLine): line is JoinableLine => line.kind === 'push' || line.kind === 'request'

/** What a line does, for joining it with the same on other PRs: any push, or asking the same of the same reviewer. */
const joinKind = (line: JoinableLine) => (line.kind === 'push' ? 'push' : `request ${line.action}`)

/**
 * One person pushing to several PRs of a stack within a few minutes, or asking for the same review
 * on them, as one line on the highest of them. Restacking and asking for a stack's review read so.
 */
function joinStackLines(dated: DatedLine[], stackOf: ActivityInput['stackOf']): DatedLine[] {
  const groups = new Map<string, { date: string; stack: ActivityStack; lines: JoinableLine[] }>()
  for (const { date, line } of dated) {
    const stack = stackOf(line.prKey)
    if (!isJoinable(line) || !line.actor || !stack) continue

    const key = `${date} ${stack.key} ${line.actor.login.toLowerCase()} ${joinKind(line)}`
    const group = groups.get(key) ?? { date, stack, lines: [] }
    group.lines.push(line)
    groups.set(key, group)
  }

  const joined = [...groups.values()].flatMap(({ date, stack, lines }) =>
    runsWithin(lines)
      .filter(run => new Set(run.map(line => line.prKey)).size > 1)
      .map(run => ({ run, joined: { date, line: joinedLine(run, stack) } })),
  )

  const replaced = new Set<ActivityLine>(joined.flatMap(({ run }) => run))
  return [...dated.filter(({ line }) => !replaced.has(line)), ...joined.map(({ joined }) => joined)]
}

/** Lines split where one comes more than the window after the first of its run. */
function runsWithin<L extends ActivityLine>(lines: L[]): L[][] {
  const runs: L[][] = []
  for (const line of [...lines].sort(byTime)) {
    const run = runs.at(-1)
    const fits = run && Date.parse(line.at) - Date.parse(run[0]!.at) <= STACK_JOIN_WINDOW_MS
    if (fits) run.push(line)
    else runs.push([line])
  }
  return runs
}

function joinedLine(run: JoinableLine[], stack: ActivityStack): JoinableLine {
  const prKeys = stack.prKeys.filter(prKey => run.some(line => line.prKey === prKey))
  const latest = run.at(-1)!
  const base = { key: `joined:${run[0]!.key}`, prKey: prKeys[0]!, unread: false }

  if (latest.kind === 'request') {
    // A request's size is its PR's, so a request on several has none.
    return { ...latest, ...base, stats: null, span: { prKeys, places: placesOf(prKeys, stack) } }
  }

  const forced = run.every(line => line.kind === 'push' && line.forced)
  const verb = forced ? 'force-pushed' : 'pushed'
  const every = prKeys.length === stack.prKeys.length
  const which = every ? `all ${prKeys.length} PRs` : `${prKeys.length} PRs`
  // A push to every PR says so, so it needs no places.
  const places = every ? [] : placesOf(prKeys, stack)
  return { ...latest, ...base, action: `${verb} ${which}`, forced, span: { prKeys, places } }
}

/** Where a stack's PRs sit in it, counted from the bottom. */
const placeOf = (prKey: string, stack: ActivityStack) => stack.prKeys.length - stack.prKeys.indexOf(prKey)

/** Places of these PRs, bottom first. */
const placesOf = (prKeys: string[], stack: ActivityStack): StackSpan['places'] =>
  prKeys.map(prKey => ({ prKey, place: placeOf(prKey, stack) })).sort((a, b) => a.place - b.place)

/** The PRs a line is on: a joined line is on several. */
const prKeysOf = (line: ActivityLine): string[] => line.span?.prKeys ?? [line.prKey]

// Entries

/** Lines that run on together, newest first. */
interface Run {
  group: string
  stack: ActivityStack | null
  lines: ActivityLine[]
}

/** A day's lines as entries, newest first: each run of lines on one PR, or one stack. */
function entriesOf(lines: ActivityLine[], input: ActivityInput): ActivityEntry[] {
  const runs: Run[] = []
  for (const line of [...lines].sort((a, b) => byTime(b, a))) {
    const stack = entryStack(line, input)
    // A stack is keyed by its bottom PR, so the kinds are told apart.
    const group = stack ? `stack:${stack.key}` : `pr:${line.prKey}`
    const run = runs.at(-1)
    // A followed PR's lines read flat, each its own entry, so "You were here" can sit between any two.
    const joins = input.follow?.kind !== 'pr' && run?.group === group
    if (joins) run.lines.push(line)
    else runs.push({ group, stack, lines: [line] })
  }
  return runs.map(toEntry)
}

/** The stack an entry of this line is named by, or null when it's named by its PR. */
function entryStack(line: ActivityLine, { follow, stackOf }: ActivityInput): ActivityStack | null {
  // What's followed is in the page's title, so entries are named by PR, but for what spans a stack's PRs.
  if (follow?.kind === 'pr') return null
  if (follow?.kind === 'stack') return line.span ? follow.stack : null
  return stackOf(line.prKey)
}

function toEntry({ group, stack, lines }: Run): ActivityEntry {
  // Keyed by its oldest line, as new lines only join on top, so its folds and highlight stay put.
  const key = `${group}:${lines.at(-1)!.key}`
  const one = [{ key, pr: null, lines }]
  if (!stack) return { key, subject: { kind: 'pr', prKey: lines[0]!.prKey }, sections: one }

  const prKeys = stack.prKeys.filter(prKey => lines.some(line => prKeysOf(line).includes(prKey)))
  const subject = { kind: 'stack', stack, prKeys } as const
  // An entry of one PR names it in its title.
  return { key, subject, sections: prKeys.length > 1 ? sectionsByPr(lines, stack) : one }
}

/**
 * A stack entry's lines by PR, each section placed by its newest line and keyed by its oldest,
 * as the entry is. A joined line stands on its own.
 */
function sectionsByPr(lines: ActivityLine[], stack: ActivityStack): ActivitySection[] {
  const sections: ActivitySection[] = []
  const byPr = new Map<string, ActivitySection>()
  for (const line of lines) {
    const existing = line.span ? undefined : byPr.get(line.prKey)
    if (existing) {
      existing.lines.push(line)
      continue
    }

    const pr = line.span ? null : { prKey: line.prKey, place: placeOf(line.prKey, stack) }
    const section: ActivitySection = { key: line.key, pr, lines: [line] }
    if (pr) byPr.set(pr.prKey, section)
    sections.push(section)
  }
  return sections.map(section => ({ ...section, key: section.lines.at(-1)!.key }))
}

/** A day's lines as the page lists them, newest first. Following one PR, each is its own entry. */
export function flatLines(day: ActivityDay): ActivityLine[] {
  return day.entries.flatMap(entry => entry.sections.flatMap(section => section.lines))
}

// You were here

/** Marks the entry "You were here" sits above: the newest from before `seenAt`, when something is above it. */
function markSeen(days: ActivityDay[], seenAt: string | null): ActivityDay[] {
  if (seenAt === null) return days

  const seen = Date.parse(seenAt)
  const walk = days.flatMap(day => day.entries.map((entry, index) => ({ day, index, entry })))
  const first = walk.findIndex(({ entry }) => Date.parse(entry.sections[0]!.lines[0]!.at) <= seen)
  if (first <= 0) return days

  const { day, index } = walk[first]!
  return days.map(other => (other === day ? { ...other, seenBefore: index } : other))
}

// Counts

/** Entries in the days shown, formed again for each role so each tab's count is what it shows. */
function countRoles(dated: DatedLine[], dates: string[], input: ActivityInput): RoleCounts {
  const count = (role: RoleFilter) => {
    const byDay = linesByDay(dated, input, role)
    return dates.reduce((sum, date) => sum + entriesOf(byDay.get(date) ?? [], input).length, 0)
  }
  return { all: count('all'), mine: count('mine'), reviewing: count('reviewing') }
}

function countPeople(lines: ActivityLine[], { viewer, policy }: ActivityInput): AuthorCounts {
  // A deleted account is no one to pick.
  const actors = lines.flatMap(line => (line.actor ? [line.actor] : []))
  return countAuthors(actors, { countedBots: policy.countedBots, viewerLogin: viewer.login })
}
