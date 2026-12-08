import { mentionsLogin } from '../domain/mentions'
import type { ProgressTone } from '../domain/prProgress'
import { wrapsInlineCommentsOnly } from '../domain/reviewers'
import type { PrRole } from '../domain/roles'
import { fileOf, reviewVerdict } from '../domain/threadActivity'
import { isMessage, sameLogin, threadMessages, type StatePolicy } from '../domain/threadState'
import { collapseTimeline, isInlineOnly, pushLabel, type TimelineItem } from '../domain/threadTimeline'
import { isUnreadMessage, type LocalState } from '../domain/threadView'
import type { Actor, ConvEvent, PullRequest, PullSnapshot, ThreadRecord, Viewer } from '../domain/types'
import { countAuthors, isBot, isOtherPerson, type AuthorCounts } from './diffComments'
import { matchesRole, type RoleCounts, type RoleFilter } from './roleFilter'
import type { StackLookup } from './threadViews'

export type ActivityCategory = 'comments' | 'reviews' | 'requests' | 'pushes' | 'lifecycle'

/** What the PR itself records, beside its conversation. */
type PrRecord =
  | { kind: 'opened' | 'merged' | 'closed'; id: string; prKey: string; at: string; actor: Actor | null }
  | { kind: 'request'; id: string; prKey: string; at: string; actor: Actor | null; reviewer: string }

/** What happened on a PR: its conversation's events, plus what the PR itself records. */
export type ActivityEvent = ConvEvent | PrRecord

export interface LineContext {
  viewer: Viewer
  local: LocalState
  policy: StatePolicy
}

interface LineBase {
  key: string
  prKey: string
  at: string
  /** Null for a deleted account. */
  actor: Actor | null
  /** What they did, after their name: "replied in export.ts:11", "pushed 2 commits". Empty beside a verdict badge. */
  action: string
  unread: boolean
  /** The PRs it's on with their places in the stack, bottom first. Set in a stack entry of several PRs, else empty. */
  places: { prKey: string; place: number }[]
}

/** A review's comment, shown under the review's line with a header. */
export interface ActivityComment {
  event: ConvEvent
  thread: ThreadRecord
  /** The thread's messages after this one, by anyone. */
  replies: number
}

export type ActivityLine =
  | (LineBase & { kind: 'comment'; event: ConvEvent; thread: ThreadRecord })
  | (LineBase & {
      kind: 'review'
      /** The review when it says something. Null for inline comments outside a review. */
      event: ConvEvent | null
      /** For `ReviewBadge`: set for approved and changes requested only. */
      reviewState: string | null
      /** Oldest first. */
      comments: ActivityComment[]
      reviewIds: string[]
      /** The review's own thread, or its first comment's. */
      threadKey: string
    })
  | (LineBase & {
      kind: 'push'
      /** Every push in it was a force-push. */
      forced: boolean
      /** The stack's PRs one push to several of them covered, top first. */
      stackPrKeys: string[] | null
    })
  | (LineBase & { kind: 'request'; /** Only when it asks the viewer. */ stats: PullRequest['stats'] })
  | (LineBase & { kind: 'opened' | 'merged' | 'closed' })

const CATEGORIES: Record<ActivityLine['kind'], ActivityCategory> = {
  comment: 'comments',
  review: 'reviews',
  request: 'requests',
  push: 'pushes',
  opened: 'lifecycle',
  merged: 'lifecycle',
  closed: 'lifecycle',
}

export function lineCategory(line: ActivityLine): ActivityCategory {
  return CATEGORIES[line.kind]
}

/** Everything that happened on a PR, before any filter. */
export function prEvents(s: PullSnapshot, policy: StatePolicy): ActivityEvent[] {
  const conversation = s.events.filter(event => event.kind !== 'description')
  const ignored = (actor: Actor | null) =>
    actor !== null && policy.ignoredLogins.some(login => sameLogin(actor.login, login))

  return [...conversation, ...prRecords(s)].filter(event => !ignored(event.actor))
}

function prRecords({ pr, reviewRequestedAt = {}, reviewRequestedBy = {} }: PullSnapshot): PrRecord[] {
  const records: PrRecord[] = [
    { kind: 'opened', id: `${pr.key}:opened`, prKey: pr.key, at: pr.createdAt, actor: pr.author },
  ]

  // Stored before it was read, a closed PR has no time, so there's no day to put it on.
  if (pr.closedAt) {
    const kind = pr.merged ? 'merged' : 'closed'
    records.push({ kind, id: `${pr.key}:${kind}`, prKey: pr.key, at: pr.closedAt, actor: pr.closedBy ?? null })
  }

  for (const [reviewer, at] of Object.entries(reviewRequestedAt)) {
    const by = reviewRequestedBy[reviewer]
    const actor: Actor | null = by ? { login: by, kind: 'user' } : null
    records.push({ kind: 'request', id: `${pr.key}:request:${reviewer}`, prKey: pr.key, at, actor, reviewer })
  }

  return records
}

/** One PR's snapshot, with what reading its events takes. */
interface PrScope extends LineContext {
  s: PullSnapshot
  threads: Map<string, ThreadRecord>
}

const RECORD_KINDS = new Set<ActivityEvent['kind']>(['opened', 'merged', 'closed', 'request'])

const isPrRecord = (event: ActivityEvent): event is PrRecord => RECORD_KINDS.has(event.kind)

const byTime = (a: { at: string }, b: { at: string }) => Date.parse(a.at) - Date.parse(b.at)

/** One PR's lines from its events, already filtered and in range, oldest first. The page forms them a day at a time. */
export function prLines(s: PullSnapshot, events: ActivityEvent[], context: LineContext): ActivityLine[] {
  const scope: PrScope = { ...context, s, threads: new Map(s.threads.map(thread => [thread.key, thread])) }
  const sorted = [...events].sort(byTime)
  const said = sorted.filter((event): event is ConvEvent => !isPrRecord(event))

  const conversation = conversationLines(said, scope)
  const records = sorted.filter(isPrRecord).map(record => recordLine(record, scope))

  return [...conversation, ...records].sort(byTime)
}

/** The conversation as the thread view collapses it, with each review holding its inline comments. */
function conversationLines(events: ConvEvent[], scope: PrScope): ActivityLine[] {
  const shown = events.filter(event => counts(event, events, scope))
  const reviewIds = new Set(shown.filter(event => event.kind === 'review').map(event => event.id))
  const standalone = shown.filter(event => event.reviewId === undefined || !reviewIds.has(event.reviewId))

  return collapseTimeline(standalone, () => true).map(item => itemLine(item, shown, scope))
}

function itemLine(item: TimelineItem, shown: ConvEvent[], scope: PrScope): ActivityLine {
  switch (item.kind) {
    case 'message': {
      const { event } = item
      if (event.kind !== 'review') return commentLine(event, scope)
      return reviewLine(event, [event], reviewComments([event], shown, scope), scope)
    }
    case 'inline': {
      const reviews = shown.filter(event => item.reviewIds.includes(event.id))
      const comments = reviewComments(reviews, shown, scope)
      // GitHub files a review around every single reply, which reads as just that reply.
      if (comments.length === 1) return commentLine(comments[0]!.event, scope)
      return reviewLine(null, reviews, comments, scope)
    }
    case 'pushes':
      return pushLine(item, scope)
  }
}

/**
 * Whether an event shows, by the thread states' rules. A review that only wraps inline
 * comments has no thread of its own, so it shows when one of its comments does.
 */
function counts(event: ConvEvent, events: ConvEvent[], scope: PrScope): boolean {
  if (event.kind === 'push' || event.kind === 'force_push') return true
  if (isInlineOnly(event)) return events.some(other => other.reviewId === event.id && counts(other, events, scope))

  const thread = findThread(event, scope)
  return thread !== undefined && isMessage(event, thread, scope.policy)
}

const findThread = (event: ConvEvent, scope: PrScope) =>
  event.threadKey ? scope.threads.get(event.threadKey) : undefined

/** The thread of a message that counted, which always has one. */
function threadOf(event: ConvEvent, scope: PrScope): ThreadRecord {
  const thread = findThread(event, scope)
  if (!thread) throw new Error(`No thread for ${event.id}`)
  return thread
}

const isUnread = (event: ConvEvent, thread: ThreadRecord, { s, viewer, local }: PrScope) =>
  s.pr.status === 'open' && isUnreadMessage(event, thread, s.pr, viewer, local)

function commentLine(event: ConvEvent, scope: PrScope): ActivityLine {
  const thread = threadOf(event, scope)
  return {
    kind: 'comment',
    key: event.id,
    prKey: scope.s.pr.key,
    at: event.at,
    actor: event.actor,
    action: commentAction(event, thread, scope),
    unread: isUnread(event, thread, scope),
    places: [],
    event,
    thread,
  }
}

function commentAction(event: ConvEvent, thread: ThreadRecord, { s, viewer, policy }: PrScope): string {
  const file = fileOf(thread)
  const byOthers = !sameLogin(event.actor?.login, viewer.login)
  if (byOthers && mentionsLogin(event.body, viewer.login)) return `mentioned you in ${file ?? 'the main thread'}`
  if (!file) return 'commented'

  const first = threadMessages(s, thread, policy)[0]
  return first?.id === event.id ? `commented on ${file}` : `replied in ${file}`
}

/** The shown comments filed in these reviews, oldest first. */
function reviewComments(reviews: ConvEvent[], shown: ConvEvent[], scope: PrScope): ActivityComment[] {
  const filed = shown.filter(event => reviews.some(review => review.id === event.reviewId))
  return filed.map(event => {
    const thread = threadOf(event, scope)
    const messages = threadMessages(scope.s, thread, scope.policy)
    const replies = messages.filter(message => Date.parse(message.at) > Date.parse(event.at)).length
    return { event, thread, replies }
  })
}

/** A review that says something, or one person's inline comments outside a review (`event` null). */
function reviewLine(
  event: ConvEvent | null,
  reviews: ConvEvent[],
  comments: ActivityComment[],
  scope: PrScope,
): ActivityLine {
  const thread = event ? threadOf(event, scope) : null
  const verdict = reviewVerdict(event)
  const reviewState = verdict.kind === 'reviewed' ? null : (event?.reviewState ?? null)
  const unread =
    (event !== null && thread !== null && isUnread(event, thread, scope)) ||
    comments.some(comment => isUnread(comment.event, comment.thread, scope))

  return {
    kind: 'review',
    key: reviews[0]!.id,
    prKey: scope.s.pr.key,
    at: reviews.at(-1)!.at,
    actor: reviews[0]!.actor,
    action: reviewState ? '' : 'reviewed',
    unread,
    places: [],
    event,
    reviewState,
    comments,
    reviewIds: reviews.map(review => review.id),
    threadKey: thread?.key ?? comments[0]!.thread.key,
  }
}

function pushLine(item: Extract<TimelineItem, { kind: 'pushes' }>, { s }: PrScope): ActivityLine {
  // The timeline names the pusher by login, so their actor comes from their events.
  const pusher = item.actor
  const actor = pusher === null ? null : (s.events.find(event => sameLogin(event.actor?.login, pusher))?.actor ?? null)
  return {
    kind: 'push',
    key: item.key,
    prKey: s.pr.key,
    at: item.at,
    actor,
    action: pushLabel({ ...item, commit: null }),
    unread: false,
    places: [],
    forced: item.forced === item.count,
    stackPrKeys: null,
  }
}

const LIFECYCLE_ACTIONS = { opened: 'opened it', merged: 'merged it', closed: 'closed it' }

function recordLine(record: PrRecord, scope: PrScope): ActivityLine {
  const base = { key: record.id, prKey: record.prKey, at: record.at, actor: record.actor, unread: false, places: [] }
  if (record.kind === 'request') return { ...base, kind: 'request', ...requestAction(record, scope) }

  const draft = record.kind === 'opened' && scope.s.pr.isDraft
  return { ...base, kind: record.kind, action: draft ? 'opened a draft' : LIFECYCLE_ACTIONS[record.kind] }
}

function requestAction(
  request: Extract<PrRecord, { kind: 'request' }>,
  { s, viewer }: PrScope,
): { action: string; stats: PullRequest['stats'] } {
  if (!sameLogin(request.reviewer, viewer.login)) {
    return { action: `asked ${reviewerName(request.reviewer, s)} to review`, stats: null }
  }

  const reviewedBefore = s.events.some(
    event =>
      event.kind === 'review' &&
      !wrapsInlineCommentsOnly(event) &&
      sameLogin(event.actor?.login, viewer.login) &&
      Date.parse(event.at) < Date.parse(request.at),
  )
  return { action: reviewedBefore ? 'asked for your review again' : 'requested your review', stats: s.pr.stats }
}

/** A reviewer as GitHub writes their login, since the request times are keyed in lowercase. */
function reviewerName(key: string, { pr, events }: PullSnapshot): string {
  for (const request of pr.reviewRequests) {
    if (request.kind === 'user' && sameLogin(request.login, key)) return request.login
  }
  return events.find(event => sameLogin(event.actor?.login, key))?.actor?.login ?? key
}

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
  /** Oldest first. */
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
const STACK_PUSH_WINDOW_MS = 10 * 60_000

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

/** The lines of one role, with stack pushes joined and the What filter applied, by day. */
function linesByDay(dated: DatedLine[], input: ActivityInput, role: RoleFilter): Map<string, ActivityLine[]> {
  // Following hides the role filter.
  const ofRole = input.follow ? dated : dated.filter(({ line }) => matchesRole(role, input.roleOf(line.prKey)))
  const { categories } = input.filters
  const shown = joinStackPushes(ofRole, input.stackOf).filter(
    ({ line }) => categories.length === 0 || categories.includes(lineCategory(line)),
  )
  return groupByDate(shown, ({ line }) => line)
}

// Pushes to several PRs of a stack

type PushLine = Extract<ActivityLine, { kind: 'push' }>

/** Pushes by one person to several PRs of a stack within a few minutes, as one line on the highest of them. */
function joinStackPushes(dated: DatedLine[], stackOf: ActivityInput['stackOf']): DatedLine[] {
  const groups = new Map<string, { date: string; stack: ActivityStack; pushes: PushLine[] }>()
  for (const { date, line } of dated) {
    if (line.kind !== 'push' || !line.actor) continue
    const stack = stackOf(line.prKey)
    if (!stack) continue

    const key = `${date} ${stack.key} ${line.actor.login.toLowerCase()}`
    const group = groups.get(key) ?? { date, stack, pushes: [] }
    group.pushes.push(line)
    groups.set(key, group)
  }

  const joined = [...groups.values()].flatMap(({ date, stack, pushes }) =>
    pushRuns(pushes)
      .filter(run => new Set(run.map(push => push.prKey)).size > 1)
      .map(run => ({ run, joined: { date, line: stackPush(run, stack) } })),
  )

  const replaced = new Set<ActivityLine>(joined.flatMap(({ run }) => run))
  return [...dated.filter(({ line }) => !replaced.has(line)), ...joined.map(({ joined }) => joined)]
}

/** Pushes split where one comes more than the window after the first of its run. */
function pushRuns(pushes: PushLine[]): PushLine[][] {
  const runs: PushLine[][] = []
  for (const push of [...pushes].sort(byTime)) {
    const run = runs.at(-1)
    const fits = run && Date.parse(push.at) - Date.parse(run[0]!.at) <= STACK_PUSH_WINDOW_MS
    if (fits) run.push(push)
    else runs.push([push])
  }
  return runs
}

function stackPush(pushes: PushLine[], stack: ActivityStack): PushLine {
  const prKeys = stack.prKeys.filter(prKey => pushes.some(push => push.prKey === prKey))
  const latest = pushes.at(-1)!
  const forced = pushes.every(push => push.forced)
  const verb = forced ? 'force-pushed' : 'pushed'
  const which = prKeys.length === stack.prKeys.length ? `all ${prKeys.length} PRs` : `${prKeys.length} PRs`

  return {
    kind: 'push',
    key: `stack-push:${pushes[0]!.key}`,
    prKey: prKeys[0]!,
    at: latest.at,
    actor: latest.actor,
    action: `${verb} ${which}`,
    unread: false,
    places: [],
    forced,
    stackPrKeys: prKeys,
  }
}

const isStackPush = (line: ActivityLine): line is PushLine & { stackPrKeys: string[] } =>
  line.kind === 'push' && line.stackPrKeys !== null

/** The PRs a line is on: a push to several PRs is on all of them. */
const prKeysOf = (line: ActivityLine): string[] => (isStackPush(line) ? line.stackPrKeys : [line.prKey])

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
  if (follow?.kind === 'stack') return isStackPush(line) ? follow.stack : null
  return stackOf(line.prKey)
}

function toEntry({ group, stack, lines }: Run): ActivityEntry {
  const newest = lines[0]!
  const key = `${group}:${newest.key}`
  const oldestFirst = [...lines].reverse()
  if (!stack) return { key, subject: { kind: 'pr', prKey: newest.prKey }, lines: oldestFirst }

  const prKeys = stack.prKeys.filter(prKey => lines.some(line => prKeysOf(line).includes(prKey)))
  // An entry of one PR names it in its title.
  const placed = prKeys.length > 1 ? oldestFirst.map(line => ({ ...line, places: placesOf(line, stack) })) : oldestFirst
  return { key, subject: { kind: 'stack', stack, prKeys }, lines: placed }
}

/** Where a line's PRs sit in the stack, bottom first. A push to every PR says so in its action instead. */
function placesOf(line: ActivityLine, stack: ActivityStack): ActivityLine['places'] {
  const prKeys = prKeysOf(line)
  if (prKeys.length === stack.prKeys.length && isStackPush(line)) return []

  return prKeys
    .map(prKey => ({ prKey, place: stack.prKeys.length - stack.prKeys.indexOf(prKey) }))
    .sort((a, b) => a.place - b.place)
}

/** Following one PR, a day's lines as the page lists them: oldest first, like its thread. Each is its own entry. */
export function flatLines(day: ActivityDay): ActivityLine[] {
  return [...day.entries].reverse().flatMap(entry => entry.lines)
}

// You were here

/** Marks the entry "You were here" sits above: the newest from before `seenAt`, when something is above it. */
function markSeen(days: ActivityDay[], seenAt: string | null): ActivityDay[] {
  if (seenAt === null) return days

  const seen = Date.parse(seenAt)
  const walk = days.flatMap(day => day.entries.map((entry, index) => ({ day, index, entry })))
  const first = walk.findIndex(({ entry }) => Date.parse(entry.lines.at(-1)!.at) <= seen)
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
