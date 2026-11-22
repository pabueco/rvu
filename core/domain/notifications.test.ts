import { describe, expect, it } from 'vitest'
import { DEFAULT_NOTIFICATION_SETTINGS, diffInbox, notificationFingerprint, notificationsFor, wantedThreads } from './notifications'
import type { ThreadState } from './threadState'
import type { ThreadView } from './threadView'

function view(key: string, state: ThreadState = 'needs_you', messageId: string | null = 'm1', extra: object = {}): ThreadView {
  return {
    state,
    reason: '',
    awaitingSince: null,
    unread: true,
    overridden: false,
    messages: [],
    lastMessage: messageId
      ? { id: messageId, kind: 'comment', prKey: 'p', at: 't', actor: { login: 'anna', kind: 'user' }, body: 'please look' }
      : null,
    pr: { repo: 'o/r', number: 7, title: 'Add retry' },
    thread: { key, kind: 'code', path: 'src/client.ts', lineRange: { start: null, end: 42 } },
    ...extra,
  } as unknown as ThreadView
}

const ready = new Set(['o/r'])

describe('diffInbox', () => {
  it('notifies about a thread newly in Needs you', () => {
    const { fresh, record } = diffInbox([view('A')], {}, ready)
    expect(fresh.map(v => v.thread.key)).toEqual(['A'])
    expect(record).toEqual({ A: 'm1' })
  })

  it('stays silent if it already told you about this message', () => {
    expect(diffInbox([view('A')], { A: 'm1' }, ready).fresh).toEqual([])
  })

  it('notifies again for a new message on the same thread', () => {
    expect(diffInbox([view('A', 'needs_you', 'm2')], { A: 'm1' }, ready).fresh).toHaveLength(1)
  })

  it('ignores every other state', () => {
    const states: ThreadState[] = ['waiting', 'addressed', 'done', 'resolved', 'quiet']
    expect(diffInbox(states.map(s => view(s, s)), {}, ready)).toEqual({ fresh: [], record: {} })
  })

  it('records a repo\'s first sync without notifying', () => {
    const { fresh, record } = diffInbox([view('A')], {}, new Set())
    expect(fresh).toEqual([])
    expect(record).toEqual({ A: 'm1' })
  })

  it('does not repeat when a thread leaves and returns with the same message', () => {
    expect(diffInbox([view('A')], { A: 'm1' }, ready).fresh).toEqual([])
  })

  it('notifies again when the viewer is asked to review again', () => {
    const request = (at: string) => view('M', 'needs_you', 'm1', { thread: { key: 'M', kind: 'main' }, reviewRequest: { at, by: 'anna', again: true } })
    expect(notificationFingerprint(request('t1'))).toBe('m1@t1')
    expect(diffInbox([request('t1')], { M: 'm1@t1' }, ready).fresh).toEqual([])
    expect(diffInbox([request('t2')], { M: 'm1@t1' }, ready).fresh).toHaveLength(1)
  })
})

describe('notificationsFor', () => {
  it('describes a code thread', () => {
    expect(notificationsFor([view('A')])).toEqual([{
      title: '#7 · client.ts:42',
      body: '@anna: please look',
      target: { kind: 'thread', threadKey: 'A' },
    }])
  })

  it('describes a review request', () => {
    const request = view('M', 'needs_you', null, { thread: { key: 'M', kind: 'main' }, reviewRequest: { at: 't1', by: 'anna', again: false } })
    expect(notificationsFor([request])[0]).toEqual({ title: 'Review requested: #7', body: 'Add retry', target: { kind: 'thread', threadKey: 'M' } })
  })

  it('describes the main thread', () => {
    const main = view('M', 'needs_you', 'm1', { thread: { key: 'M', kind: 'main' } })
    expect(notificationsFor([main])[0]!.title).toBe('#7 · main thread')
  })

  it('flattens and shortens long text', () => {
    const long = view('A')
    long.lastMessage!.body = `line one\n\n${'x'.repeat(300)}`
    const { body } = notificationsFor([long])[0]!
    expect(body).not.toContain('\n')
    expect(body.length).toBeLessThan(140)
  })

  it('keeps up to three separate', () => {
    expect(notificationsFor([view('A'), view('B'), view('C')])).toHaveLength(3)
  })

  it('summarizes more than that, opening the inbox', () => {
    expect(notificationsFor([view('A'), view('B'), view('C'), view('D')])).toEqual([{
      title: '4 threads need you',
      body: 'Open your inbox to see them.',
      target: { kind: 'inbox' },
    }])
  })

  it('handles nothing', () => {
    expect(notificationsFor([])).toEqual([])
  })
})

describe('wantedThreads', () => {
  const reply = view('A')
  const request = view('M', 'needs_you', 'm1', { reviewRequest: { at: 't1', by: 'anna', again: false } })

  it('keeps every thread by default', () => {
    expect(wantedThreads([reply, request], DEFAULT_NOTIFICATION_SETTINGS)).toEqual([reply, request])
  })

  it('treats review requests and replies as separate kinds', () => {
    expect(wantedThreads([reply, request], { ...DEFAULT_NOTIFICATION_SETTINGS, reviewRequests: false })).toEqual([reply])
    expect(wantedThreads([reply, request], { ...DEFAULT_NOTIFICATION_SETTINGS, threads: false })).toEqual([request])
  })
})
