import { describe, expect, it } from 'vitest'
import {
  answerTurn,
  newConversation,
  newTurn,
  startTurn,
  type Conversation,
  type QuestionSubject,
} from '../agents/conversation'
import type { Reference } from '../agents/references'
import type { AgentResponse, Item, ResponseAgent, ResponseKind } from '../agents/reports'
import type { ThreadView } from '../domain/threadView'
import { item, report } from '../testing/builders'
import {
  agentEntries,
  firstToShow,
  itemDetail,
  questionRow,
  reportHeading,
  shownEntry,
  startsCollapsed,
  visibleRows,
} from './agentList'

const lines: QuestionSubject = {
  kind: 'lines',
  anchor: { path: 'a/b.ts', commit: 'h', place: { subject: 'lines', side: 'new', startSide: 'new', start: 2, end: 3 } },
}

const conversation = (id: string, askedAt: string, subject: QuestionSubject = lines): Conversation =>
  newConversation(id, 'o/r#1', subject, newTurn(`${id}-t`, 'why?', askedAt))

const at = (time: string) => `2026-12-12T${time}:00Z`
const agreed: Item['answer'] = { kind: 'agree', note: '', at: at('11:00') }
const done: Item['answer'] = { kind: 'done', note: '', at: at('11:00') }
const dismissed: Item['answer'] = { kind: 'dismiss', note: '', at: at('11:00') }

const answered = (asked: Conversation, answeredAt: string): Conversation => {
  const run = { agentId: 'a', runId: 'r', sessionId: 's', worktree: '/w', base: 'b', head: 'h', at: answeredAt }
  const [turn] = asked.turns
  return { ...asked, turns: [answerTurn(startTurn(turn!, run), { text: 'So.', references: [], at: answeredAt })] }
}

describe('agentEntries', () => {
  it('lists reports by when they started and questions by their last message, newest first', () => {
    const reports = [report({ key: 'r1', at: at('10:00') }), report({ key: 'r2', at: at('12:00') })]
    const questions = [answered(conversation('old', at('09:00')), at('13:00')), conversation('new', at('11:00'))]

    const entries = agentEntries(reports, [], questions, [])

    expect(entries.map(entry => (entry.kind === 'report' ? entry.report.key : entry.conversation.id))).toEqual([
      'old',
      'r2',
      'new',
      'r1',
    ])
  })

  it('gives each report its items, in the order they were reported', () => {
    const items = [item({ key: 'i1' }), item({ key: 'i2', reportKey: 'r2' }), item({ key: 'i3' })]

    const [entry] = agentEntries([report()], items, [], [])

    expect(entry).toMatchObject({ kind: 'report', items: [{ key: 'i1' }, { key: 'i3' }] })
  })

  it('puts the inspected reports first, in step order', () => {
    const reports = [
      report({ key: 'r1', at: at('10:00') }),
      report({ key: 'r2', at: at('12:00') }),
      report({ key: 'r3', at: at('11:00') }),
    ]
    const questions = [conversation('new', at('13:00'))]

    const entries = agentEntries(reports, [], questions, ['r1', 'r3'])

    expect(entries.map(entry => (entry.kind === 'report' ? entry.report.key : entry.conversation.id))).toEqual([
      'r1',
      'r3',
      'new',
      'r2',
    ])
  })

  it("leaves out an item's chat", () => {
    const chat = conversation('i', at('10:00'), { kind: 'item', itemKey: 'i1' })

    expect(agentEntries([], [], [chat], [])).toEqual([])
  })
})

describe('startsCollapsed', () => {
  it('collapses a report with nothing to decide', () => {
    expect(startsCollapsed([])).toBe(true)
    expect(startsCollapsed([item({ needsYou: false }), item({ answer: agreed })])).toBe(true)
    expect(startsCollapsed([item({ needsYou: false }), item()])).toBe(false)
  })
})

describe('visibleRows', () => {
  const entries = agentEntries(
    [report({ key: 'r1', at: at('12:00') }), report({ key: 'r2', at: at('11:00') })],
    [item({ key: 'i1' }), item({ key: 'i2', reportKey: 'r2', needsYou: false }), item({ key: 'i3', reportKey: 'r2' })],
    [conversation('c', at('10:00'))],
    [],
  )
  const isCollapsed = (...keys: string[]) => {
    return (entry: (typeof entries)[number]) => entry.kind === 'report' && keys.includes(entry.report.key)
  }

  it("skips a collapsed report's items", () => {
    expect(visibleRows(entries, isCollapsed('r1'))).toEqual([
      { kind: 'report', key: 'r1' },
      { kind: 'report', key: 'r2' },
      { kind: 'item', key: 'i2' },
      { kind: 'item', key: 'i3' },
      { kind: 'question', id: 'c' },
    ])
  })

  it('shows the first item in view that needs the user first, else the first entry', () => {
    expect(firstToShow(entries, isCollapsed())).toEqual({ kind: 'item', key: 'i1' })
    expect(firstToShow(entries, isCollapsed('r1'))).toEqual({ kind: 'item', key: 'i3' })
    expect(firstToShow(entries, isCollapsed('r1', 'r2'))).toEqual({ kind: 'report', key: 'r1' })
    expect(firstToShow([], isCollapsed())).toBeNull()
  })

  it('finds what a selection shows, an item with its report', () => {
    expect(shownEntry(entries, { kind: 'report', key: 'r2' })).toMatchObject({ report: { key: 'r2' } })
    expect(shownEntry(entries, { kind: 'item', key: 'i3' })).toMatchObject({
      item: { key: 'i3' },
      report: { key: 'r2' },
    })
    expect(shownEntry(entries, { kind: 'question', id: 'c' })).toMatchObject({ conversation: { id: 'c' } })
    expect(shownEntry(entries, { kind: 'item', key: 'gone' })).toBeNull()
  })
})

describe('reportHeading', () => {
  it('counts what awaits the user', () => {
    const items = [item(), item({ answer: agreed }), item({ needsYou: false }), item()]

    expect(reportHeading(items, false).needsYou).toBe(2)
  })

  it('says something is important only while collapsed', () => {
    const items = [item({ important: true })]

    expect(reportHeading(items, true).important).toBe(true)
    expect(reportHeading(items, false).important).toBe(false)
    expect(reportHeading([item()], true).important).toBe(false)
  })

  it('stays important when agreed, until the item is done or dismissed', () => {
    const important = (answer: Item['answer']) => reportHeading([item({ important: true, answer })], true).important

    expect(important(agreed)).toBe(true)
    expect(important(done)).toBe(false)
    expect(important(dismissed)).toBe(false)
  })
})

describe('itemDetail', () => {
  const nameOf = (agent: ResponseAgent) => agent.name
  const said = (kind: ResponseKind): AgentResponse => ({
    agent: { id: 'codex', name: 'Codex' },
    kind,
    note: '',
    references: [],
    code: null,
    runId: 'run-2',
    at: at('11:30'),
  })
  const noThread = () => null
  const onLogin: Reference = { kind: 'lines', path: 'auth/login.ts', at: 'head', start: 41, end: 41 }
  const bug = item({ labels: ['Bug'], references: [onLogin] })

  const thread = {
    thread: { kind: 'code', path: 'auth/session.ts', lineRange: { start: 24, end: 26 } },
    messages: [{ actor: { login: 'jonas', kind: 'user' } }],
  } as unknown as ThreadView
  const onComment = item({ references: [onLogin, { kind: 'comment', threadKey: 'T1' }] })

  const text = (...args: [Item, (key: string) => ThreadView | null]) => itemDetail(...args, nameOf).text

  it('says what it is and where', () => {
    expect(text(bug, noThread)).toBe('Bug · login.ts:41')
    expect(text({ ...bug, answer: agreed }, noThread)).toBe('Bug · login.ts:41 · Agreed')
    expect(text(item({ labels: ['Bug', 'Export'], references: [] }), noThread)).toBe('Bug, Export')
    expect(text(item({ references: [{ kind: 'file', path: 'auth/login.ts' }] }), noThread)).toBe('login.ts')
  })

  it('ends in the newest response while it has no answer', () => {
    const disagreed = { ...bug, responses: [said('disagree')] }

    expect(itemDetail(disagreed, noThread, nameOf)).toEqual({
      text: 'Bug · login.ts:41 · Codex disagrees',
      disagrees: true,
    })
    expect(itemDetail({ ...disagreed, answer: agreed }, noThread, nameOf)).toEqual({
      text: 'Bug · login.ts:41 · Agreed',
      disagrees: false,
    })
  })

  it('names the comment it is about', () => {
    expect(text(onComment, () => thread)).toBe('jonas · session.ts:24')
    expect(text(onComment, noThread)).toBe('login.ts:41')
  })

  it('names the marked lines rather than a comment that isn’t marked', () => {
    const [lines, comment] = onComment.references

    expect(text({ ...onComment, references: [{ ...lines!, showHere: true }, comment!] }, () => thread)).toBe(
      'login.ts:41',
    )
  })

  it('says only how it was settled, and by whom if not the user', () => {
    expect(text({ ...bug, responses: [said('done')] }, noThread)).toBe('Done by Codex')
    expect(text({ ...bug, answer: agreed, responses: [said('done')] }, noThread)).toBe('Done by Codex')
    expect(text({ ...bug, answer: done }, noThread)).toBe('Done')
    expect(text({ ...bug, answer: dismissed }, noThread)).toBe('Dismissed')
  })
})

describe('questionRow', () => {
  it('shows the first question, what it is about, and whether an answer is unread', () => {
    expect(questionRow(answered(conversation('c', at('10:00')), at('10:02')), () => null)).toEqual({
      question: 'why?',
      about: 'lines b.ts:2',
      unread: true,
      at: at('10:02'),
    })
  })
})
