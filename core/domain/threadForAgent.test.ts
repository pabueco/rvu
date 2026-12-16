import { describe, expect, it } from 'vitest'
import { joinedForAgent, threadForAgent, threadsForAgent } from './threadForAgent'
import type { ThreadView } from './threadView'

type AgentView = Pick<ThreadView, 'thread' | 'pr' | 'messages'>

const lucy = { id: 'm1', body: 'This retries forever if the token expired. Can we cap it?', actor: { login: 'lucy' } }
const me = { id: 'm2', body: 'Good catch, will do.', actor: { login: 'me' } }

function view(overrides: { lineRange?: object | null; diffHunk?: string | null; messages?: object[] } = {}): AgentView {
  const {
    lineRange = { start: 42, end: 48 },
    diffHunk = '@@ -40,3 +40,3 @@\n-a\n+b',
    messages = [lucy, me],
  } = overrides
  return {
    thread: { kind: 'code', path: 'src/sync/retry.ts', lineRange, diffHunk },
    pr: { number: 123, headOid: 'abc1234def' },
    messages,
  } as unknown as AgentView
}

describe('threadForAgent', () => {
  it('gives the place, the conversation and the hunk', () => {
    expect(threadForAgent(view())).toBe(
      [
        'src/sync/retry.ts:42-48 (PR #123, head abc1234)',
        '',
        '@lucy: This retries forever if the token expired. Can we cap it?',
        '',
        '@me: Good catch, will do.',
        '',
        '```diff',
        '@@ -40,3 +40,3 @@\n-a\n+b',
        '```',
      ].join('\n'),
    )
  })

  it('fences a hunk that contains backticks with a longer fence', () => {
    const text = threadForAgent(view({ diffHunk: '@@ -1 +1 @@\n+```js' }))

    expect(text.endsWith(['````diff', '@@ -1 +1 @@\n+```js', '````'].join('\n'))).toBe(true)
  })

  it('names an outdated thread’s file without lines', () => {
    const text = threadForAgent(view({ lineRange: null }))

    expect(text.split('\n')[0]).toBe('src/sync/retry.ts (PR #123, head abc1234)')
  })

  it('leaves out the diff block without a hunk', () => {
    const text = threadForAgent(view({ diffHunk: null }))

    expect(text).not.toContain('```')
    expect(text.endsWith('@me: Good catch, will do.')).toBe(true)
  })

  it('calls a deleted account ghost', () => {
    const text = threadForAgent(view({ messages: [{ ...lucy, actor: null }] }))

    expect(text).toContain('@ghost: This retries')
  })

  it('leaves out minimized messages', () => {
    const text = threadForAgent(view({ messages: [{ ...lucy, minimized: true }, me] }))

    expect(text).not.toContain('@lucy')
    expect(text).toContain('@me:')
  })

  it('trims each message', () => {
    const text = threadForAgent(view({ messages: [{ ...lucy, body: '  hi\n' }] }))

    expect(text).toContain('@lucy: hi')
  })
})

describe('a thread without a place', () => {
  const header = (kind: string) =>
    threadForAgent({
      ...view(),
      thread: { kind, path: null, lineRange: null, diffHunk: null },
    } as unknown as AgentView).split('\n')[0]

  it('starts with the main thread', () => {
    expect(header('main')).toBe('Main thread (PR #123, head abc1234)')
  })

  it('starts with the review', () => {
    expect(header('review_summary')).toBe('Review (PR #123, head abc1234)')
  })
})

describe('threadsForAgent', () => {
  it('joins threads with a rule', () => {
    const a = view()
    const b = view({ messages: [me] })

    expect(threadsForAgent([a, b] as ThreadView[])).toBe(threadForAgent(a) + '\n\n---\n\n' + threadForAgent(b))
  })
})

describe('joinedForAgent', () => {
  it('separates texts by a rule', () => {
    expect(joinedForAgent(['a', 'b'])).toBe('a\n\n---\n\nb')
  })
})
