import { describe, expect, it } from 'vitest'
import { item, report } from '../testing/builders'
import type { ItemReference, Reference } from './references'
import {
  awaitsYou,
  changedItem,
  changedReport,
  isSettled,
  isShownUnder,
  itemOutcome,
  itemStatus,
  nextKey,
  reportOfRun,
  respond,
  runsOfReport,
  storedItem,
  toggleAnswer,
  withDraft,
  withNote,
  type ItemAnswer,
  type ResponseAgent,
  type ResponseKind,
} from './reports'

const AT = '2026-12-12T12:00:00Z'
const lines: Reference = { kind: 'lines', path: 'lib/csv.ts', at: 'head', start: 3, end: 4 }
const later = { base: 'b1', head: 'h2', snapshot: false }

const agreed = (note = ''): ItemAnswer => ({ kind: 'agree', note, at: AT })
const dismissed: ItemAnswer = { kind: 'dismiss', note: '', at: AT }
const LATER = '2026-12-12T13:00:00Z'
const codex = { id: 'codex', name: 'Codex' }
const said = (kind: ResponseKind, agent: ResponseAgent = codex, at = AT) => ({
  agent,
  kind,
  note: 'Tried it',
  references: [],
  code: null,
  runId: 'run-2',
  at,
})

describe('nextKey', () => {
  it('is one past the highest number', () => {
    expect(nextKey('i', ['i1', 'i10', 'i2'])).toBe('i11')
    expect(nextKey('r', [])).toBe('r1')
  })

  it('counts only keys of its own kind', () => {
    expect(nextKey('r', ['r1', 'i7'])).toBe('r2')
  })
})

describe('changedItem', () => {
  const by = { runId: 'run-2', code: later, at: AT }

  it('keeps what was left out, its code and the answer', () => {
    const before = item({ answer: agreed('soon') })

    expect(changedItem(before, { needsYou: false }, by)).toEqual({
      ...before,
      needsYou: false,
      runId: 'run-2',
      at: AT,
    })
  })

  it('takes the code its new lines were read at', () => {
    expect(changedItem(item(), { references: [lines] }, by)).toMatchObject({ references: [lines], code: later })
  })

  it('keeps its code when the new references point at no lines', () => {
    const references: Reference[] = [{ kind: 'file', path: 'lib/csv.ts' }]

    expect(changedItem(item(), { references }, by).code).toEqual(item().code)
  })
})

describe('changedReport', () => {
  it('keeps what was left out, and takes new code only with new lines', () => {
    expect(changedReport(report(), { title: 'Second look' }, later)).toEqual(report({ title: 'Second look' }))
    expect(changedReport(report(), { references: [lines] }, later).code).toEqual(later)
  })
})

describe('awaitsYou and isSettled', () => {
  it('follow what the item needs and its answer', () => {
    expect(awaitsYou(item())).toBe(true)
    expect(awaitsYou(item({ needsYou: false }))).toBe(false)
    expect(awaitsYou(item({ answer: agreed() }))).toBe(false)

    expect(isSettled(item())).toBe(false)
    expect(isSettled(item({ answer: agreed() }))).toBe(false)
    expect(isSettled(item({ answer: dismissed }))).toBe(true)
    expect(isSettled(item({ answer: { kind: 'done', note: '', at: AT } }))).toBe(true)
  })
})

describe('toggleAnswer', () => {
  it('takes the same answer back', () => {
    const once = toggleAnswer(item(), 'agree', AT)

    expect(once.answer).toEqual(agreed())
    expect(toggleAnswer(once, 'agree', AT).answer).toBeNull()
  })

  it("keeps the user's note with another answer", () => {
    expect(toggleAnswer(item({ answer: agreed('only for v2') }), 'done', AT).answer).toEqual({
      kind: 'done',
      note: 'only for v2',
      at: AT,
    })
  })
})

describe('withNote', () => {
  it("sets the user's note", () => {
    expect(withNote(item({ answer: agreed() }), 'soon').answer).toEqual(agreed('soon'))
  })

  it('leaves an item without an answer as it is', () => {
    expect(withNote(item(), 'soon')).toEqual(item())
  })
})

describe('withDraft', () => {
  const draft = { threadKey: 't', createdAt: AT }

  it('agrees, whatever it was answered with', () => {
    expect(withDraft(item(), draft, null, AT)).toMatchObject({ answer: agreed(), draft })
    expect(withDraft(item({ answer: dismissed }), draft, dismissed, AT)).toMatchObject({ answer: agreed(), draft })
  })

  it('leaves an agreement as it is', () => {
    const before = item({ answer: agreed('But keep it short') })

    expect(withDraft(before, draft, before.answer, '2026-12-13T12:00:00Z').answer).toEqual(before.answer)
  })

  it('leaves an answer given while it was drafted', () => {
    const changed = item({ answer: dismissed })

    expect(withDraft(changed, draft, null, AT)).toMatchObject({ answer: dismissed, draft })
  })
})

describe('responses', () => {
  it('keeps one per agent, the newest', () => {
    const twice = respond(respond(item(), said('agree')), said('disagree', codex, LATER))

    expect(twice.responses).toEqual([said('disagree', codex, LATER)])
  })

  it('tells an agent rvu doesn’t know by its name', () => {
    const both = respond(respond(item(), said('agree', { id: null, name: 'Count' })), said('agree'))

    expect(both.responses).toHaveLength(2)
  })

  it('refuses done on an item the user dismissed, and keeps agree and disagree', () => {
    const turnedDown = item({ answer: dismissed })

    expect(() => respond(turnedDown, said('done'))).toThrow('The developer dismissed i1. Leave it as it is.')
    expect(respond(turnedDown, said('disagree')).responses).toHaveLength(1)
  })

  it('lets an agent’s done settle it, and the row show done over an agreement', () => {
    const done = respond(item({ answer: agreed('Yes') }), said('done'))

    expect(isSettled(done)).toBe(true)
    expect(itemOutcome(done)).toBe('done')
    expect(itemOutcome(item({ answer: agreed() }))).toBe('agree')
    expect(itemOutcome(item())).toBeNull()
  })

  it('makes a disagreement need the user until they answer', () => {
    const informational = item({ needsYou: false })

    expect(awaitsYou(respond(informational, said('disagree')))).toBe(true)
    expect(awaitsYou(respond({ ...informational, answer: agreed() }, said('disagree')))).toBe(false)
  })

  it('says the user’s answer, else the newest response', () => {
    const nameOf = (agent: ResponseAgent) => agent.name

    expect(itemStatus(item(), nameOf)).toBeNull()
    expect(itemStatus(respond(item(), said('disagree')), nameOf)).toEqual({ text: 'Codex disagrees', disagrees: true })
    expect(itemStatus(respond(item(), said('agree')), nameOf)).toEqual({ text: 'Codex agrees', disagrees: false })
    expect(itemStatus(respond(item(), said('done')), nameOf)).toEqual({ text: 'Done by Codex', disagrees: false })

    const answered = respond(item({ answer: agreed() }), said('disagree'))
    expect(itemStatus(answered, nameOf)).toEqual({ text: 'Agreed', disagrees: false })

    const finished = respond(item({ answer: agreed() }), said('done'))
    expect(itemStatus(finished, nameOf)).toEqual({ text: 'Done by Codex', disagrees: false })
    expect(itemStatus({ ...finished, answer: dismissed }, nameOf)).toEqual({ text: 'Dismissed', disagrees: false })
  })

  it('counts a run that responded to a report’s items among its runs', () => {
    const checked = respond(item(), said('agree'))

    expect(runsOfReport(report(), [checked]).has('run-2')).toBe(true)
    expect(reportOfRun('run-2', [report()], [checked])?.key).toBe('r1')
  })

  it('migrates an agent’s done answer to a response, keeping the user’s note as an agreement', () => {
    const old = {
      ...item(),
      responses: undefined,
      answer: { kind: 'done', note: 'With a test', at: AT, by: { name: 'Codex', note: 'Fixed' } },
    }

    expect(storedItem(old)).toMatchObject({
      answer: { kind: 'agree', note: 'With a test', at: AT },
      responses: [{ agent: { id: null, name: 'Codex' }, kind: 'done', note: 'Fixed', references: [], code: null }],
    })
  })

  it('migrates answers the user gave, and items without responses', () => {
    const old = { ...item(), responses: undefined, answer: { kind: 'done', note: '', at: AT, by: null } }

    expect(storedItem(old)).toEqual(item({ answer: { kind: 'done', note: '', at: AT } }))
    expect(storedItem({ ...item(), responses: undefined })).toEqual(item())
  })
})

describe('reportOfRun', () => {
  it('is the one the run started, whatever else it answered', () => {
    const reports = [report({ key: 'r1' }), report({ key: 'r2', runId: 'run-2' })]
    const marked = respond(item({ reportKey: 'r1' }), said('done'))

    expect(reportOfRun('run-2', reports, [marked])?.key).toBe('r2')
  })

  it('is else the one it last reported an item to', () => {
    const reports = [report({ key: 'r1' }), report({ key: 'r2' }), report({ key: 'r2', prKey: 'o/r#2' })]
    const items = [
      item({ key: 'i1', reportKey: 'r2', runId: 'run-2', at: '2026-12-12T11:00:00Z' }),
      item({ key: 'i2', reportKey: 'r1', runId: 'run-2', at: '2026-12-12T10:30:00Z' }),
    ]

    expect(reportOfRun('run-2', reports, items)).toEqual(report({ key: 'r2' }))
    expect(reportOfRun('run-3', reports, items)).toBeNull()
  })
})

describe('runsOfReport', () => {
  it('is the one that started it, and those its session went on in', () => {
    const items = [
      item({ runId: 'run-2' }),
      item({ key: 'i2', reportKey: 'r2', runId: 'run-3' }),
      item({ prKey: 'o/r#2', runId: 'run-4' }),
    ]

    expect(runsOfReport(report(), items)).toEqual(new Set(['run-1', 'run-2']))
  })
})

describe('isShownUnder', () => {
  const on = (threadKey: string, showHere?: true): ItemReference => ({
    kind: 'comment',
    threadKey,
    ...(showHere && { showHere }),
  })

  it('shows under a comment only where that reference is marked', () => {
    const marked = item({ references: [on('o/r#1:t:T1', true), on('o/r#1:t:T2'), { ...lines, showHere: true }] })

    expect(isShownUnder(marked, { kind: 'comment', threadKey: 'o/r#1:t:T1' })).toBe(true)
    expect(isShownUnder(marked, { kind: 'comment', threadKey: 'o/r#1:t:T2' })).toBe(false)
    expect(isShownUnder(marked, { kind: 'comment', threadKey: 'o/r#1:t:T3' })).toBe(false)
  })

  it('is shown under an item it marks, as under a comment', () => {
    const linked = item({ key: 'i5', references: [{ kind: 'item', itemKey: 'i1', showHere: true }] })

    expect(isShownUnder(linked, { kind: 'item', itemKey: 'i1' })).toBe(true)
    expect(isShownUnder(linked, { kind: 'comment', threadKey: 'i1' })).toBe(false)
  })
})
