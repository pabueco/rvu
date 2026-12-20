import { describe, expect, it } from 'vitest'
import type { ThreadState } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { ThreadKind } from '../domain/types'
import type { AgentResponse, Item, ResponseKind } from '../agents/reports'
import { item as reported, report } from '../testing/builders'
import { itemId, pickableItems } from './items'

const message = (id: string, login: string, body: string) => ({ id, body, actor: { login } })

function threadView(
  key: string,
  extra: { kind?: ThreadKind; state?: ThreadState; path?: string; messages?: object[] } = {},
): ThreadView {
  const { kind = 'code', state = 'needs_you', path = 'src/session.ts', messages } = extra
  const all = messages ?? [message('m1', 'lucy', 'Cap the retries'), message('m2', 'me', 'Will do')]

  return {
    thread: { key, kind, path, lineRange: { start: 24, end: 24 } },
    state,
    messages: all,
    lastFromOthers: all.findLast(m => (m as { actor: { login: string } }).actor.login !== 'me') ?? null,
    lastMessage: all.at(-1) ?? null,
  } as unknown as ThreadView
}

const agreed: Item['answer'] = { kind: 'agree', note: '', at: 't' }
const dismissed: Item['answer'] = { kind: 'dismiss', note: '', at: 't' }
const said = (kind: ResponseKind): AgentResponse => ({
  agent: { id: 'codex', name: 'Codex' },
  kind,
  note: '',
  references: [],
  code: null,
  runId: 'run-2',
  at: 't',
})

describe('itemId', () => {
  it('tells a comment from an item with the same key', () => {
    expect(itemId({ kind: 'comment', key: 'x' })).not.toBe(itemId({ kind: 'item', key: 'x' }))
  })
})

const itemOf = (key: string, extra: Partial<Item> = {}) => reported({ key, title: `Title of ${key}`, ...extra })

describe('pickableItems', () => {
  it('ticks the code comments that need you and the items the user agreed with', () => {
    const items = pickableItems([threadView('t1')], [report()], [itemOf('i1', { answer: agreed })])

    expect(items.map(item => [item.ref, item.ticked])).toEqual([
      [{ kind: 'comment', key: 't1' }, true],
      [{ kind: 'item', key: 'i1' }, true],
    ])
  })

  it('lists other open comments and undecided items without ticking them', () => {
    const views = [
      threadView('main', { kind: 'main' }),
      threadView('waiting', { state: 'waiting' }),
      threadView('addressed', { state: 'addressed' }),
      threadView('quiet', { state: 'quiet' }),
    ]
    const items = pickableItems(views, [report()], [itemOf('i1')])

    expect(items.map(item => item.ref.key)).toEqual(['main', 'waiting', 'addressed', 'quiet', 'i1'])
    expect(items.some(item => item.ticked)).toBe(false)
    expect(items.at(-1)?.section).toBe('undecided')
  })

  it('files an unanswered item that does not need the user as information, after the others', () => {
    const items = pickableItems(
      [threadView('t1', { state: 'waiting' })],
      [report()],
      [itemOf('i1', { needsYou: false }), itemOf('i2', { answer: agreed })],
    )

    expect(items.map(item => [item.ref.key, item.section, item.ticked])).toEqual([
      ['t1', 'comments', false],
      ['i2', 'agreed', true],
      ['i1', 'information', false],
    ])
  })

  it('ticks an item the user agreed with even when it does not need them', () => {
    const [agreedItem] = pickableItems([], [report()], [itemOf('i1', { needsYou: false, answer: agreed })])

    expect(agreedItem).toMatchObject({ section: 'agreed', ticked: true })
  })

  it('ticks an agreed item even when an agent disagrees, and not one an agent finished', () => {
    const items = [
      itemOf('i1', { answer: agreed, responses: [said('disagree')] }),
      itemOf('i2', { answer: agreed, responses: [said('done')] }),
    ]

    expect(pickableItems([], [report()], items).map(({ ref, ticked }) => [ref.key, ticked])).toEqual([['i1', true]])
  })

  it('leaves out what is settled, the description, empty threads and items done or dismissed', () => {
    const views = [
      threadView('done', { state: 'done' }),
      threadView('resolved', { state: 'resolved' }),
      threadView('description', { kind: 'description' }),
      threadView('empty', { messages: [] }),
    ]
    const items = [itemOf('i1', { answer: dismissed }), itemOf('i2', { responses: [said('done')] })]

    expect(pickableItems(views, [report()], items)).toEqual([])
  })

  it('names an item by its labels and its title, in the place its first lines are in', () => {
    const lines = { kind: 'lines' as const, path: 'server/export.ts', at: 'base' as const, start: 20, end: 24 }
    const [first] = pickableItems([], [report()], [itemOf('i1', { labels: ['Bug', 'Export'], references: [lines] })])

    expect(first).toMatchObject({
      from: 'Bug, Export',
      place: 'export.ts:20-24 before this PR',
      preview: 'Title of i1',
    })
  })

  it('names the place of an item by its file, else by its report, when it has no lines', () => {
    const items = pickableItems(
      [],
      [report({ title: 'Address comments' })],
      [
        itemOf('i1', { references: [{ kind: 'file', path: 'server/export.ts' }] }),
        itemOf('i2', { references: [{ kind: 'comment', threadKey: 'T1' }] }),
        itemOf('i3', { references: [] }),
      ],
    )

    expect(items.map(item => [item.from, item.place])).toEqual([
      [null, 'export.ts'],
      [null, 'Address comments'],
      [null, 'Address comments'],
    ])
  })

  it('puts the newest report first, and each report’s items in the order they were reported', () => {
    const reports = [
      report({ key: 'r1', at: '2026-12-12T10:00:00Z' }),
      report({ key: 'r2', at: '2026-12-12T11:00:00Z' }),
    ]
    const items = [
      itemOf('i1', { reportKey: 'r1' }),
      itemOf('i2', { reportKey: 'r2' }),
      itemOf('i3', { reportKey: 'r1' }),
      itemOf('i4', { reportKey: 'r2' }),
    ]

    expect(pickableItems([], reports, items).map(item => item.ref.key)).toEqual(['i2', 'i4', 'i1', 'i3'])
  })

  it('shows a code thread by its first message and a main thread by the last one from someone else', () => {
    const messages = [message('m1', 'lucy', 'First'), message('m2', 'anna', 'Second'), message('m3', 'me', 'Mine')]
    const [code, main] = pickableItems(
      [threadView('t1', { messages }), threadView('main', { kind: 'main', messages })],
      [],
      [],
    )

    expect(code).toMatchObject({ from: 'lucy', place: 'session.ts:24', preview: 'First' })
    expect(main).toMatchObject({ from: 'anna', place: 'Main thread', preview: 'Second' })
  })

  it('lists a main thread only the viewer wrote in, with their last message', () => {
    const [main] = pickableItems(
      [threadView('main', { kind: 'main', messages: [message('m1', 'me', 'Mine')] })],
      [],
      [],
    )

    expect(main).toMatchObject({ ticked: false, from: 'me', preview: 'Mine' })
  })

  it('leaves the PR’s description out of its main thread', () => {
    const description = { ...message('m0', 'lucy', 'What this PR does'), kind: 'description' }
    const mine = message('m1', 'me', 'Mine')
    const views = [
      threadView('only-description', { kind: 'main', messages: [description] }),
      threadView('commented', { kind: 'main', messages: [description, mine] }),
    ]

    expect(pickableItems(views, [], [])).toMatchObject([{ ref: { key: 'commented' }, from: 'me', preview: 'Mine' }])
  })

  it('names a review thread', () => {
    const [review] = pickableItems([threadView('r1', { kind: 'review_summary', state: 'waiting' })], [], [])

    expect(review?.place).toBe('Review')
  })

  it('puts ticked ones first within a section', () => {
    const views = [threadView('waiting', { state: 'waiting' }), threadView('needs')]
    const items = pickableItems(views, [report()], [itemOf('i1'), itemOf('i2', { answer: agreed })])

    expect(items.map(item => item.ref.key)).toEqual(['needs', 'waiting', 'i2', 'i1'])
  })
})
