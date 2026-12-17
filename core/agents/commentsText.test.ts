import { describe, expect, it } from 'vitest'
import type { ConvEvent, ThreadRecord } from '../domain/types'
import type { ThreadView } from '../domain/threadView'
import { commentsText } from './commentsText'

const message = (login: string, kind: 'user' | 'bot', body: string, extra: Partial<ConvEvent> = {}) =>
  ({ actor: { login, kind }, body, ...extra }) as ConvEvent

const thread = (over: Partial<ThreadRecord>, messages: ConvEvent[]): ThreadView =>
  ({
    thread: {
      key: 'o/r#7:t:1',
      kind: 'code',
      isResolved: true,
      isOutdated: false,
      path: 'a.ts',
      lineRange: { start: 4, end: 6 },
      place: { subject: 'lines', side: 'old', startSide: 'old', start: 4, end: 6 },
      ...over,
    },
    messages,
  }) as unknown as ThreadView

describe('commentsText', () => {
  it('has kinds of author, and no hidden messages', () => {
    const threads = [
      thread({}, [
        message('me', 'user', 'mine'),
        message('coderabbit', 'bot', 'Looks good'),
        message('bob', 'user', 'hidden', { minimized: true }),
        message('bob', 'user', 'hi'),
      ]),
    ]
    const [comment] = JSON.parse(commentsText(threads, 'Me')) as [{ messages: unknown }]

    expect(comment).toMatchObject({
      id: 'o/r#7:t:1',
      kind: 'code',
      path: 'a.ts',
      at: 'base',
      start: 4,
      end: 6,
      resolved: true,
      outdated: false,
    })
    expect(comment.messages).toEqual([
      { author: 'me', authorKind: 'you', body: 'mine' },
      { author: 'coderabbit', authorKind: 'bot', body: 'Looks good' },
      { author: 'bob', authorKind: 'person', body: 'hi' },
    ])
  })

  it('says which threads are in the viewer’s review, not submitted yet', () => {
    const threads = (['pending', 'waiting'] as const).map(state => ({ ...thread({}, []), state }))

    expect(JSON.parse(commentsText(threads, 'Me'))).toMatchObject([{ pending: true }, { pending: false }])
  })

  it('cuts long text by bots only, and says where the rest is', () => {
    const [kept, long] = ['x'.repeat(1500), 'x'.repeat(1501)]
    const url = 'https://github.com/o/r/pull/7#discussion_r1'
    const threads = [
      thread({}, [
        message('bob', 'user', long),
        message('coderabbit', 'bot', kept),
        message('coderabbit', 'bot', long, { url }),
        message('coderabbit', 'bot', long),
      ]),
    ]
    const [comment] = JSON.parse(commentsText(threads, 'Me')) as [{ messages: { body: string }[] }]

    expect(comment.messages.map(({ body }) => body)).toEqual([
      long,
      kept,
      `${kept}\n\n[Cut off by rvu. The whole message: ${url}]`,
      `${kept}\n\n[Cut off by rvu.]`,
    ])
  })
})
