import { describe, expect, it } from 'vitest'
import type { ConvEvent, ThreadRecord } from '../domain/types'
import type { ThreadView } from '../domain/threadView'
import { commentsText } from './commentsText'

const message = (login: string, kind: 'user' | 'bot', body: string, minimized = false) =>
  ({ actor: { login, kind }, body, minimized }) as ConvEvent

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
  it('has kinds of author, no hidden messages and long bot text cut', () => {
    const threads = [
      thread({}, [
        message('me', 'user', 'mine'),
        message('coderabbit', 'bot', 'x'.repeat(2000)),
        message('bob', 'user', 'hidden', true),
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
      { author: 'coderabbit', authorKind: 'bot', body: 'x'.repeat(1500) },
      { author: 'bob', authorKind: 'person', body: 'hi' },
    ])
  })
})
