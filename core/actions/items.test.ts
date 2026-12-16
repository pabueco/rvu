import { describe, expect, it } from 'vitest'
import type { ThreadState } from '../domain/threadState'
import type { ThreadView } from '../domain/threadView'
import type { ThreadKind } from '../domain/types'
import { finding } from '../testing/builders'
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

const agreed = { kind: 'agreed' as const, at: 't', draft: null }
const dismissed = { kind: 'dismissed' as const, at: 't', reason: null, note: '' }

describe('itemId', () => {
  it('tells a comment from a finding with the same key', () => {
    expect(itemId({ kind: 'comment', key: 'x' })).not.toBe(itemId({ kind: 'finding', key: 'x' }))
  })
})

describe('pickableItems', () => {
  it('ticks the code comments that need you and the agreed findings', () => {
    const items = pickableItems([threadView('t1')], [finding({ key: 'f1', decision: agreed })])

    expect(items.map(item => [item.ref, item.ticked])).toEqual([
      [{ kind: 'comment', key: 't1' }, true],
      [{ kind: 'finding', key: 'f1' }, true],
    ])
  })

  it('lists but does not tick other open comments and undecided findings', () => {
    const views = [
      threadView('main', { kind: 'main' }),
      threadView('waiting', { state: 'waiting' }),
      threadView('addressed', { state: 'addressed' }),
      threadView('quiet', { state: 'quiet' }),
    ]
    const items = pickableItems(views, [finding({ key: 'f1' })])

    expect(items.map(item => item.ref.key)).toEqual(['main', 'waiting', 'addressed', 'quiet', 'f1'])
    expect(items.some(item => item.ticked)).toBe(false)
    expect(items.at(-1)?.section).toBe('undecided')
  })

  it('leaves out what is settled, the description, empty threads and decided findings', () => {
    const views = [
      threadView('done', { state: 'done' }),
      threadView('resolved', { state: 'resolved' }),
      threadView('description', { kind: 'description' }),
      threadView('empty', { messages: [] }),
    ]
    const findings = [
      finding({ key: 'f1', decision: dismissed }),
      finding({ key: 'f2', decision: agreed, addressed: { by: finding().found, note: '', regions: [] } }),
    ]

    expect(pickableItems(views, findings)).toEqual([])
  })

  it('shows a code thread by its first message and a main thread by the last one from someone else', () => {
    const messages = [message('m1', 'lucy', 'First'), message('m2', 'anna', 'Second'), message('m3', 'me', 'Mine')]
    const [code, main] = pickableItems(
      [threadView('t1', { messages }), threadView('main', { kind: 'main', messages })],
      [],
    )

    expect(code).toMatchObject({ author: 'lucy', place: 'session.ts:24', preview: 'First' })
    expect(main).toMatchObject({ author: 'anna', place: 'Main thread', preview: 'Second' })
  })

  it('lists a main thread only the viewer wrote in, with their last message', () => {
    const [main] = pickableItems([threadView('main', { kind: 'main', messages: [message('m1', 'me', 'Mine')] })], [])

    expect(main).toMatchObject({ ticked: false, author: 'me', preview: 'Mine' })
  })

  it('leaves the PR’s description out of its main thread', () => {
    const description = { ...message('m0', 'lucy', 'What this PR does'), kind: 'description' }
    const mine = message('m1', 'me', 'Mine')
    const views = [
      threadView('only-description', { kind: 'main', messages: [description] }),
      threadView('commented', { kind: 'main', messages: [description, mine] }),
    ]

    expect(pickableItems(views, [])).toMatchObject([{ ref: { key: 'commented' }, author: 'me', preview: 'Mine' }])
  })

  it('names a review thread', () => {
    const [review] = pickableItems([threadView('r1', { kind: 'review_summary', state: 'waiting' })], [])

    expect(review?.place).toBe('Review')
  })

  it('puts ticked ones first within a section', () => {
    const views = [threadView('waiting', { state: 'waiting' }), threadView('needs')]
    const items = pickableItems(views, [finding({ key: 'f1' }), finding({ key: 'f2', decision: agreed })])

    expect(items.map(item => item.ref.key)).toEqual(['needs', 'waiting', 'f2', 'f1'])
  })
})
