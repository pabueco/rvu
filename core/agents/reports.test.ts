import { describe, expect, it } from 'vitest'
import { item, report } from '../testing/builders'
import type { ItemReference, Reference } from './references'
import {
  awaitsYou,
  changedItem,
  changedReport,
  isSettled,
  isShownUnder,
  markDone,
  mayChange,
  nextKey,
  reportOfRun,
  runsOfReport,
  runsWithNews,
  toggleAnswer,
  withDraft,
  withNote,
  type ItemAnswer,
} from './reports'

const AT = '2026-12-12T12:00:00Z'
const lines: Reference = { kind: 'lines', path: 'lib/csv.ts', at: 'head', start: 3, end: 4 }
const later = { base: 'b1', head: 'h2', snapshot: false }

const agreed = (note = ''): ItemAnswer => ({ kind: 'agree', note, at: AT })
const dismissed: ItemAnswer = { kind: 'dismiss', note: '', at: AT }
const doneByAgent: ItemAnswer = {
  kind: 'done',
  note: 'soon',
  at: AT,
  by: { name: 'Codex', note: 'Fixed in 4f2a1c9' },
}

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

describe('mayChange', () => {
  it('is for the session that made it, in whatever run', () => {
    expect(mayChange(report(), { runId: 'run-2', sessionId: 's1' })).toBe(true)
    expect(mayChange(report(), { runId: 'run-2', sessionId: 's2' })).toBe(false)
  })

  it('is for the run that made it when it has no session', () => {
    const byCommand = report({ agent: null })

    expect(mayChange(byCommand, { runId: 'run-1', sessionId: null })).toBe(true)
    expect(mayChange(byCommand, { runId: 'run-2', sessionId: null })).toBe(false)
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
    expect(isSettled(item({ answer: doneByAgent }))).toBe(true)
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
      by: null,
    })
  })

  it('takes back what an agent marked done', () => {
    expect(toggleAnswer(item({ answer: doneByAgent }), 'done', AT).answer).toBeNull()
  })

  it("keeps the user's note and not the agent's with another answer", () => {
    expect(toggleAnswer(item({ answer: doneByAgent }), 'agree', AT).answer).toEqual(agreed('soon'))
  })
})

describe('withNote', () => {
  it("sets the user's note, and leaves an agent's as it is", () => {
    expect(withNote(item({ answer: agreed() }), 'soon').answer).toEqual(agreed('soon'))
    expect(withNote(item({ answer: doneByAgent }), 'later').answer).toEqual({ ...doneByAgent, note: 'later' })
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

describe('markDone', () => {
  const by = { name: 'Codex', note: 'Fixed in 4f2a1c9', at: AT }

  it("replaces an agreement, keeps the user's note, and says who did it", () => {
    expect(markDone(item({ answer: agreed('soon') }), by)).toEqual({ ok: true, item: item({ answer: doneByAgent }) })
  })

  it('fails on a dismissed item', () => {
    expect(markDone(item({ key: 'i3', answer: dismissed }), by)).toEqual({
      ok: false,
      error: 'The developer dismissed i3. Leave it as it is.',
    })
  })

  it('leaves what the user marked done as theirs', () => {
    const byUser = item({ answer: { kind: 'done', note: 'by hand', at: AT, by: null } })

    expect(markDone(byUser, by)).toEqual({ ok: true, item: byUser })
  })
})

describe('reportOfRun', () => {
  it('is the one the run started, whatever else it answered', () => {
    const reports = [report({ key: 'r1' }), report({ key: 'r2', runId: 'run-2' })]
    const marked = item({ reportKey: 'r1', answer: doneByAgent })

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

describe('runsWithNews', () => {
  const readAt = '2026-12-12T11:00:00Z'
  const since = { runId: 'run-2', at: '2026-12-12T11:30:00Z' }

  it("names the run of an item that came since the user looked, not the report's", () => {
    expect(runsWithNews([report({ readAt })], [item(since)])).toEqual(new Set(['run-2']))
  })

  it('counts every item of a report never looked at', () => {
    expect(runsWithNews([report()], [item()])).toEqual(new Set(['run-1']))
  })

  it.each([
    ['is answered', item({ ...since, answer: agreed() })],
    ['needs nothing', item({ ...since, needsYou: false })],
    ['was there when the user looked', item()],
  ])('leaves out an item that %s', (_, left) => {
    expect(runsWithNews([report({ readAt })], [left])).toEqual(new Set())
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

    expect(isShownUnder(marked, 'o/r#1:t:T1')).toBe(true)
    expect(isShownUnder(marked, 'o/r#1:t:T2')).toBe(false)
    expect(isShownUnder(marked, 'o/r#1:t:T3')).toBe(false)
  })
})
