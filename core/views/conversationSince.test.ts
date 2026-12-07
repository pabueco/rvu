import { describe, expect, it } from 'vitest'
import { codeThread, pr } from '../testing/builders'
import type { ThreadView } from '../domain/threadView'
import type { ThreadRecord } from '../domain/types'
import type { ChangesState } from './changesSince'
import { forAgentThreads } from './conversationSince'

const PULL = pr(1, { baseRef: 'main', stats: { additions: 1, deletions: 1, changedFiles: 4 } })
function view(
  id: string,
  extra: Omit<Partial<ThreadView>, 'thread'> & { thread?: Partial<ThreadRecord> } = {},
): ThreadView {
  const { thread, ...rest } = extra
  return {
    thread: codeThread(PULL, id, thread),
    pr: PULL,
    messages: [],
    lastMessage: null,
    lastFromOthers: null,
    review: null,
    unread: true,
    firstUnread: null,
    overridden: false,
    state: 'needs_you',
    reason: '',
    awaitingSince: null,
    ...rest,
  }
}

const ready = (threads: string[]): ChangesState => ({
  kind: 'ready',
  changes: { pushes: [], threads, files: [], older: { base: 'm0', files: [] }, newer: { base: 'm0', files: [] } },
})

describe('forAgentThreads', () => {
  const t1 = view('t1')
  const t2 = view('t2')

  it('takes open comments whose code didn’t change', () => {
    expect(forAgentThreads([t1, t2], ready([t1.thread.key]))).toEqual([t2])
  })

  it('takes every comment on All changes and when the starting head is gone', () => {
    expect(forAgentThreads([t1, t2], null)).toEqual([t1, t2])
    expect(forAgentThreads([t1, t2], { kind: 'gone', note: 'x' })).toEqual([t1, t2])
  })

  it('takes none while comparing or after a failure', () => {
    expect(forAgentThreads([t1, t2], { kind: 'loading' })).toEqual([])
    expect(forAgentThreads([t1, t2], { kind: 'failed', reason: 'x' })).toEqual([])
  })
})
