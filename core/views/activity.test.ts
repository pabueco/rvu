import { describe, expect, it } from 'vitest'
import type { PrRole } from '../domain/roles'
import { DEFAULT_POLICY } from '../domain/threadState'
import { emptyLocalState } from '../domain/threadView'
import type { Actor, PullRequest, PullSnapshot } from '../domain/types'
import {
  ciBot,
  inline,
  jonas,
  mainThread,
  push,
  review,
  reviewLine,
  summaryThread,
  t,
  viewer,
} from '../testing/activity'
import { anna, codeThread, comment, me, pr, snapshot } from '../testing/builders'
import {
  buildActivity,
  flatLines,
  type ActivityEntry,
  type ActivityFilters,
  type ActivityInput,
  type ActivityPage,
  type ActivityStack,
} from './activity'
import type { RoleFilter } from './roleFilter'

const noFilters: ActivityFilters = { repo: null, role: 'all', people: null, categories: [] }

/** The page on Thursday 2026-12-03 at noon UTC, with nothing filtered or followed. */
function build(input: Partial<ActivityInput> = {}): ActivityPage {
  return buildActivity({
    snapshots: [],
    stackOf: () => null,
    roleOf: () => 'mine',
    viewer,
    local: emptyLocalState(),
    policy: DEFAULT_POLICY,
    filters: noFilters,
    follow: null,
    timeZone: 'UTC',
    now: new Date('2026-12-03T12:00:00Z'),
    earlierDays: 0,
    seenAt: null,
    ...input,
  })
}

const filtered = (filters: Partial<ActivityFilters>) => ({ filters: { ...noFilters, ...filters } })

const on = (date: string, time = '10:00') => `${date}T${time}:00Z`

/** A PR whose main thread holds these comments, each by an actor at a time. */
function talk(number: number, said: [Actor | null, string][], extra: Partial<PullRequest> = {}): PullSnapshot {
  const p = pr(number, extra)
  const main = mainThread(p)
  const events = said.map(([actor, at]) => ({ ...comment(main.key, p.key, anna, at), actor }))
  return snapshot(p, { threads: [main], events })
}

/** A PR the viewer pushed to once. */
function pushedTo(number: number, at: string, kind: 'push' | 'force_push' = 'force_push'): PullSnapshot {
  const p = pr(number)
  return snapshot(p, { events: [push(p, me, at, { kind })] })
}

/** A stack of these PRs, top first, keyed by its bottom PR as the app's stacks are. */
function newStack(...numbers: number[]): ActivityStack {
  return { key: `o/r#${numbers.at(-1)}`, title: 'Session refresh', prKeys: numbers.map(n => `o/r#${n}`), tone: null }
}

const lookup = (stack: ActivityStack) => (prKey: string) => (stack.prKeys.includes(prKey) ? stack : null)

/** A PR where the viewer asked jonas to review it. */
function askedJonas(number: number, at: string): PullSnapshot {
  return snapshot(pr(number), { reviewRequestedAt: { jonas: at }, reviewRequestedBy: { jonas: 'me' } })
}

const dates = (page: ActivityPage) => page.days.map(day => day.date)
const entries = (page: ActivityPage) => page.days.flatMap(day => day.entries)
const linesOf = (entry: ActivityEntry) => entry.sections.flatMap(section => section.lines)
const shownLines = (page: ActivityPage) => entries(page).flatMap(linesOf)

describe('buildActivity', () => {
  it('opens on today and the last earlier day with activity', () => {
    const page = build({
      now: new Date('2026-11-30T12:00:00Z'),
      snapshots: [
        talk(1, [
          [anna, on('2026-11-25')],
          [anna, on('2026-11-27')],
        ]),
      ],
    })

    expect(dates(page)).toEqual(['2026-11-30', '2026-11-27'])
    expect(page.days.map(day => day.name)).toEqual(['Today', 'Friday'])
    expect(page.earlier).toEqual({ name: 'Wednesday' })
    expect(page.end).toBeNull()
  })

  it('shows today even with nothing in it', () => {
    const unreadConversation = { ...talk(2, [[anna, on('2026-12-03')]]), detailUpdatedAt: null }
    const page = build({ snapshots: [talk(1, [[anna, on('2026-12-02')]]), unreadConversation] })

    expect(page.days[0]).toMatchObject({ date: '2026-12-03', name: 'Today', label: 'Dec 3', entries: [] })
    expect(page.days[1]).toMatchObject({ date: '2026-12-02', name: 'Yesterday', label: 'Dec 2' })
  })

  it('adds an earlier day for each one asked for', () => {
    const s = talk(1, [
      [anna, on('2026-11-30')],
      [anna, on('2026-12-01')],
      [anna, on('2026-12-02')],
    ])
    const page = build({ snapshots: [s], earlierDays: 1 })

    expect(dates(page)).toEqual(['2026-12-03', '2026-12-02', '2026-12-01'])
    expect(page.earlier).toEqual({ name: 'Monday' })
  })

  it('ends at two weeks', () => {
    const s = talk(1, [
      [anna, on('2026-11-19')],
      [anna, on('2026-11-20')],
    ])
    const page = build({ snapshots: [s], earlierDays: 5 })

    expect(dates(page)).toEqual(['2026-12-03', '2026-11-20'])
    expect(page.earlier).toBeNull()
    expect(page.end).toBe('twoWeeks')
  })

  it('puts days in the local time zone', () => {
    const page = build({ timeZone: 'Europe/Berlin', snapshots: [talk(1, [[anna, '2026-12-02T23:30:00Z']])] })

    expect(dates(page)).toEqual(['2026-12-03'])
    expect(page.days[0]!.entries).toHaveLength(1)
  })

  it('makes one entry of a run on one PR, its lines newest first', () => {
    const page = build({
      snapshots: [
        talk(1, [
          [anna, t(3)],
          [me, t(2)],
          [anna, t(1)],
        ]),
      ],
    })

    expect(entries(page)).toHaveLength(1)
    expect(entries(page)[0]!.subject).toEqual({ kind: 'pr', prKey: 'o/r#1' })
    expect(linesOf(entries(page)[0]!).map(line => line.at)).toEqual([t(3), t(2), t(1)])
  })

  it('starts a new entry when another PR comes between', () => {
    const page = build({
      snapshots: [
        talk(1, [
          [anna, t(1)],
          [anna, t(3)],
        ]),
        talk(2, [[anna, t(2)]]),
      ],
    })

    expect(entries(page).map(entry => entry.subject)).toEqual([
      { kind: 'pr', prKey: 'o/r#1' },
      { kind: 'pr', prKey: 'o/r#2' },
      { kind: 'pr', prKey: 'o/r#1' },
    ])
  })

  it('makes one entry of a run on one stack', () => {
    const session = newStack(2, 1)
    const page = build({ snapshots: [talk(1, [[anna, t(1)]]), talk(2, [[anna, t(2)]])], stackOf: lookup(session) })

    expect(entries(page).map(entry => entry.subject)).toEqual([
      { kind: 'stack', stack: session, prKeys: ['o/r#2', 'o/r#1'] },
    ])
  })

  it('filters before forming entries', () => {
    const page = build({
      snapshots: [
        talk(1, [
          [me, t(1)],
          [me, t(3)],
        ]),
        talk(2, [[anna, t(2)]]),
      ],
      ...filtered({ people: { kind: 'person', login: 'me' } }),
    })

    expect(entries(page)).toHaveLength(1)
    expect(linesOf(entries(page)[0]!)).toHaveLength(2)
  })

  it('filters by repo, role, people and category', () => {
    const p1 = pr(1)
    const main1 = mainThread(p1)
    const first = snapshot(p1, {
      threads: [main1],
      events: [comment(main1.key, p1.key, anna, t(1)), push(p1, anna, t(2))],
    })
    const otherRepo = talk(2, [[jonas, t(3)]], { repo: 'x/y', key: 'x/y#2' })
    const p3 = pr(3)
    const main3 = mainThread(p3)
    const code3 = codeThread(p3, '1')
    const reviewing = snapshot(p3, {
      threads: [main3, code3],
      events: [comment(code3.key, p3.key, ciBot, t(4)), comment(main3.key, p3.key, me, t(5))],
    })
    const roleOf = (prKey: string): PrRole => (prKey === p3.key ? 'reviewing' : 'mine')
    const shown = (filters: Partial<ActivityFilters>) =>
      shownLines(build({ snapshots: [first, otherRepo, reviewing], roleOf, ...filtered(filters) })).map(line => [
        line.prKey,
        line.kind,
        line.actor?.login,
      ])

    expect(shown({ repo: 'x/y' })).toEqual([['x/y#2', 'comment', 'jonas']])
    expect(shown({ role: 'reviewing' })).toEqual([
      ['o/r#3', 'comment', 'me'],
      ['o/r#3', 'comment', 'ci-bot'],
    ])
    expect(shown({ people: { kind: 'bots' } })).toEqual([['o/r#3', 'comment', 'ci-bot']])
    expect(shown({ people: { kind: 'people' } })).toEqual([
      ['x/y#2', 'comment', 'jonas'],
      ['o/r#1', 'push', 'anna'],
      ['o/r#1', 'comment', 'anna'],
    ])
    expect(shown({ categories: ['pushes'] })).toEqual([['o/r#1', 'push', 'anna']])
  })

  it('matches a person whatever the case of their login', () => {
    const page = build({
      snapshots: [
        talk(1, [
          [me, t(1)],
          [anna, t(2)],
        ]),
      ],
      ...filtered({ people: { kind: 'person', login: 'ME' } }),
    })

    expect(shownLines(page).map(line => line.actor?.login)).toEqual(['me'])
  })

  it('reads one push to every PR of a stack as one line, its places saying which', () => {
    const session = newStack(3, 2, 1)
    const page = build({
      snapshots: [pushedTo(1, t(0)), pushedTo(2, t(1)), pushedTo(3, t(2))],
      stackOf: lookup(session),
    })

    expect(shownLines(page)).toMatchObject([
      {
        kind: 'push',
        prKey: 'o/r#3',
        actor: me,
        at: t(2),
        action: 'force-pushed',
        span: {
          prKeys: ['o/r#3', 'o/r#2', 'o/r#1'],
          places: [
            { prKey: 'o/r#1', place: 1 },
            { prKey: 'o/r#2', place: 2 },
            { prKey: 'o/r#3', place: 3 },
          ],
        },
      },
    ])
  })

  it('reads one push to some PRs of a stack as one line', () => {
    const stackOf = lookup(newStack(3, 2, 1))
    const page = build({ snapshots: [pushedTo(2, t(1)), pushedTo(3, t(2))], stackOf })

    expect(shownLines(page)).toHaveLength(1)
    const line = shownLines(page)[0]!
    expect(line).toMatchObject({ prKey: 'o/r#3', action: 'force-pushed' })
    expect(line.span).toEqual({
      prKeys: ['o/r#3', 'o/r#2'],
      places: [
        { prKey: 'o/r#2', place: 2 },
        { prKey: 'o/r#3', place: 3 },
      ],
    })

    const withPlainPush = build({ snapshots: [pushedTo(2, t(1), 'push'), pushedTo(3, t(2))], stackOf })
    expect(shownLines(withPlainPush).map(line => line.action)).toEqual(['pushed'])
  })

  it('keeps an entry keyed the same when a push on another PR joins its push', () => {
    const stackOf = lookup(newStack(3, 2, 1))
    const middle = pushedTo(2, t(1))

    const before = entries(build({ snapshots: [middle], stackOf }))[0]!
    const after = entries(build({ snapshots: [middle, pushedTo(3, t(2))], stackOf }))[0]!

    expect(linesOf(after)[0]!.span).not.toBeNull()
    expect(after.key).toBe(before.key)
  })

  it('keeps pushes apart that are further apart than ten minutes', () => {
    const page = build({ snapshots: [pushedTo(2, t(0)), pushedTo(3, t(11))], stackOf: lookup(newStack(3, 2, 1)) })

    expect(shownLines(page).map(line => [line.prKey, line.action])).toEqual([
      ['o/r#3', 'force-pushed'],
      ['o/r#2', 'force-pushed'],
    ])
  })

  it('reads one person asking for the same review on several PRs of a stack as one line', () => {
    const page = build({ snapshots: [askedJonas(1, t(1)), askedJonas(2, t(2))], stackOf: lookup(newStack(3, 2, 1)) })

    expect(shownLines(page)).toMatchObject([
      {
        kind: 'request',
        prKey: 'o/r#2',
        at: t(2),
        action: 'asked jonas to review',
        span: {
          prKeys: ['o/r#2', 'o/r#1'],
          places: [
            { prKey: 'o/r#1', place: 1 },
            { prKey: 'o/r#2', place: 2 },
          ],
        },
      },
    ])
  })

  it('gives each PR of a stack entry its own section, by its newest line', () => {
    const middle = talk(2, [[anna, t(3)]])
    const pushedMiddle = { ...middle, events: [...middle.events, push(middle.pr, me, t(5), { kind: 'force_push' })] }
    const page = build({
      snapshots: [
        talk(1, [
          [anna, t(1)],
          [anna, t(4)],
        ]),
        pushedMiddle,
        pushedTo(3, t(5)),
      ],
      stackOf: lookup(newStack(3, 2, 1)),
    })

    const [entry] = entries(page)
    expect(entry!.sections.map(section => [section.pr, section.lines.map(line => line.at)])).toEqual([
      [null, [t(5)]],
      [{ prKey: 'o/r#1', place: 1 }, [t(4), t(1)]],
      [{ prKey: 'o/r#2', place: 2 }, [t(3)]],
    ])
  })

  it('gives a stack entry of one PR one section, as its title names the PR', () => {
    const page = build({ snapshots: [talk(2, [[anna, t(2)]])], stackOf: lookup(newStack(2, 1)) })

    expect(entries(page)[0]!.sections).toMatchObject([{ pr: null }])
  })

  it('keeps an entry and its sections keyed the same when newer lines join them', () => {
    const stackOf = lookup(newStack(2, 1))
    const bottom = talk(1, [[anna, t(1)]])
    const top = talk(2, [[anna, t(2)]])
    const later = (s: PullSnapshot, at: string) => ({
      ...s,
      events: [...s.events, comment(s.threads[0]!.key, s.pr.key, anna, at)],
    })

    const before = entries(build({ snapshots: [bottom, top], stackOf }))[0]!
    const after = entries(build({ snapshots: [later(bottom, t(3)), later(top, t(4))], stackOf }))[0]!

    expect(linesOf(after)).toHaveLength(4)
    expect(after.key).toBe(before.key)
    expect(after.sections.map(section => section.key)).toEqual(before.sections.map(section => section.key))
  })

  it('counts entries per role, each as its tab would show them', () => {
    const roles: Record<string, PrRole> = { 'o/r#1': 'mine', 'o/r#2': 'reviewing', 'o/r#3': 'involved' }
    const snapshots = [
      talk(1, [
        [anna, t(1)],
        [anna, t(3)],
      ]),
      talk(2, [[anna, t(2)]]),
      talk(3, [[anna, t(4)]]),
    ]
    const page = build({ snapshots, roleOf: prKey => roles[prKey]!, ...filtered({ role: 'reviewing' }) })

    expect(page.roleCounts).toEqual({ all: 4, mine: 1, reviewing: 1 })
  })

  it('counts each role over its own days, whichever one is picked', () => {
    const roles: Record<string, PrRole> = { 'o/r#1': 'mine', 'o/r#2': 'reviewing', 'o/r#3': 'involved' }
    // Only the PR the viewer is merely involved in moved on the latest day before today.
    const snapshots = [
      talk(1, [[anna, '2026-12-10T10:00:00Z']]),
      talk(2, [[anna, '2026-12-10T11:00:00Z']]),
      talk(3, [[anna, '2026-12-11T10:00:00Z']]),
    ]
    const countsWith = (role: RoleFilter) =>
      build({
        snapshots,
        roleOf: prKey => roles[prKey]!,
        now: new Date('2026-12-12T12:00:00Z'),
        ...filtered({ role }),
      }).roleCounts

    expect(countsWith('all')).toEqual({ all: 1, mine: 1, reviewing: 1 })
    expect(countsWith('mine')).toEqual(countsWith('all'))
    expect(countsWith('reviewing')).toEqual(countsWith('all'))
  })

  it('counts people before the People filter, and not ghosts', () => {
    const p = pr(1)
    const main = mainThread(p)
    const code = codeThread(p, '1')
    const s = snapshot(p, {
      threads: [main, code],
      events: [
        comment(main.key, p.key, me, t(1)),
        comment(main.key, p.key, anna, t(2)),
        comment(main.key, p.key, jonas, t(3)),
        comment(main.key, p.key, anna, t(4)),
        comment(code.key, p.key, ciBot, t(5)),
        { ...comment(main.key, p.key, anna, t(6)), actor: null },
      ],
    })
    const page = build({ snapshots: [s], ...filtered({ people: { kind: 'person', login: 'jonas' } }) })
    const ghostLines = shownLines(build({ snapshots: [s] })).filter(line => line.actor === null)

    expect(ghostLines).toHaveLength(1)
    expect(page.people).toEqual({
      viewer: 1,
      people: [
        { actor: anna, count: 2 },
        { actor: ciBot, count: 1 },
        { actor: jonas, count: 1 },
      ],
      peopleTotal: 3,
      botsTotal: 1,
    })
  })

  it('places You were here above the newest entry from before it', () => {
    const snapshots = [
      talk(1, [[anna, on('2026-12-02', '10:00')]]),
      talk(2, [[anna, on('2026-12-03', '09:00')]]),
      talk(3, [[anna, on('2026-12-03', '11:00')]]),
    ]
    const seenToday = build({ snapshots, seenAt: on('2026-12-03', '10:00') })
    const seenYesterday = build({ snapshots, seenAt: on('2026-12-02', '11:00') })

    expect(seenToday.days.map(day => day.seenBefore)).toEqual([1, null])
    expect(seenYesterday.days.map(day => day.seenBefore)).toEqual([null, 0])
  })

  it('shows no You were here line with nothing above it', () => {
    const page = build({ snapshots: [talk(1, [[anna, t(1)]]), talk(2, [[anna, on('2026-12-02')]])], seenAt: t(5) })

    expect(page.days.map(day => day.seenBefore)).toEqual([null, null])
  })

  it('compares times whatever their precision', () => {
    const page = build({
      snapshots: [talk(1, [[anna, '2026-12-03T10:00:00Z']]), talk(2, [[anna, '2026-12-03T10:30:00Z']])],
      seenAt: '2026-12-03T10:00:00.000Z',
    })

    expect(page.days[0]!.seenBefore).toBe(1)
  })

  it('follows one PR back to the day it opened', () => {
    const followed = talk(
      1,
      [
        [anna, on('2026-11-10')],
        [anna, t(1)],
      ],
      { createdAt: on('2026-11-01', '09:00') },
    )
    const other = talk(2, [[anna, t(2)]])
    const page = build({
      snapshots: [followed, other],
      follow: { kind: 'pr', prKey: 'o/r#1' },
      roleOf: () => 'reviewing',
      ...filtered({ repo: 'x/y', role: 'mine' }),
    })

    expect(dates(page)).toEqual(['2026-12-03', '2026-11-10', '2026-11-01'])
    expect(shownLines(page).map(line => [line.prKey, line.kind])).toEqual([
      ['o/r#1', 'comment'],
      ['o/r#1', 'comment'],
      ['o/r#1', 'opened'],
    ])
    expect(page.earlier).toBeNull()
    expect(page.end).toBe('prStart')
  })

  it('gives each line of a followed PR its own entry, so You were here can sit between them', () => {
    const followed = talk(1, [
      [anna, t(1)],
      [me, t(2)],
      [anna, t(3)],
    ])
    const page = build({
      snapshots: [followed],
      follow: { kind: 'pr', prKey: 'o/r#1' },
      stackOf: lookup(newStack(2, 1)),
      seenAt: t(2),
    })

    expect(page.days[0]!.entries.map(entry => [entry.subject, linesOf(entry).map(line => line.at)])).toEqual([
      [{ kind: 'pr', prKey: 'o/r#1' }, [t(3)]],
      [{ kind: 'pr', prKey: 'o/r#1' }, [t(2)]],
      [{ kind: 'pr', prKey: 'o/r#1' }, [t(1)]],
    ])
    expect(page.days[0]!.seenBefore).toBe(1)
    expect(flatLines(page.days[0]!).map(line => line.at)).toEqual([t(3), t(2), t(1)])
  })

  it('follows a stack by PR, with a push to several PRs as its own entry', () => {
    const session = newStack(3, 2, 1)
    const p1 = pr(1, { createdAt: on('2026-11-02') })
    const main1 = mainThread(p1)
    const bottom = snapshot(p1, {
      threads: [main1],
      events: [
        comment(main1.key, p1.key, anna, t(1)),
        push(p1, me, t(2), { kind: 'force_push' }),
        comment(main1.key, p1.key, anna, t(4)),
      ],
    })
    const p2 = pr(2, { createdAt: on('2026-11-05') })
    const middle = snapshot(p2, { events: [push(p2, me, t(3), { kind: 'force_push' })] })
    const top = talk(3, [[anna, on('2026-11-06', '11:00')]], { createdAt: on('2026-11-06') })
    const page = build({
      snapshots: [bottom, middle, top, talk(4, [[anna, t(5)]])],
      stackOf: lookup(session),
      follow: { kind: 'stack', stack: session },
    })

    expect(page.days[0]!.entries.map(entry => entry.subject)).toEqual([
      { kind: 'pr', prKey: 'o/r#1' },
      { kind: 'stack', stack: session, prKeys: ['o/r#2', 'o/r#1'] },
      { kind: 'pr', prKey: 'o/r#1' },
    ])
    expect(dates(page)).toEqual(['2026-12-03', '2026-11-06', '2026-11-05', '2026-11-02'])
    expect(page.earlier).toBeNull()
    expect(page.end).toBeNull()
  })

  it('keeps an event just inside the two weeks, in a time zone a day ahead', () => {
    // Noon UTC is already Friday 4 December on Kiritimati, so the range starts Saturday 21 November there.
    const page = build({
      timeZone: 'Pacific/Kiritimati',
      earlierDays: 13,
      snapshots: [
        talk(1, [
          [anna, on('2026-11-20', '09:30')],
          [anna, on('2026-11-20', '10:30')],
        ]),
      ],
    })

    expect(dates(page)).toEqual(['2026-12-04', '2026-11-21'])
    expect(shownLines(page).map(line => line.at)).toEqual([on('2026-11-20', '10:30')])
  })

  it("keeps a review's comments on the day it was submitted", () => {
    const p = pr(1)
    const code = codeThread(p, '1')
    const reviewed = (writtenAt: string, submittedAt: string) => {
      const submitted = review(p, me, submittedAt, 'COMMENTED', { body: 'Some notes', inlineCommentCount: 1 })
      const events = [inline(code, me, writtenAt, submitted.id), submitted]
      return build({ snapshots: [snapshot(p, { threads: [code, summaryThread(p, submitted)], events })] })
    }

    const yesterdayToToday = reviewed(on('2026-12-02', '22:00'), on('2026-12-03', '09:00'))
    expect(dates(yesterdayToToday)).toEqual(['2026-12-03'])
    expect(reviewLine(shownLines(yesterdayToToday)[0]).comments).toHaveLength(1)

    const intoTheRange = reviewed(on('2026-11-19', '23:00'), on('2026-11-20', '08:00'))
    expect(dates(intoTheRange)).toEqual(['2026-12-03', '2026-11-20'])
    expect(shownLines(intoTheRange)).toHaveLength(1)
    expect(reviewLine(shownLines(intoTheRange)[0]).comments).toHaveLength(1)

    const writtenLongBefore = reviewed(on('2026-11-10'), on('2026-11-20', '08:00'))
    expect(reviewLine(shownLines(writtenLongBefore)[0]).comments).toHaveLength(1)
  })
})
