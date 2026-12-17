import { describe, expect, it } from 'vitest'
import { threadActivity } from './threadActivity'
import type { ThreadView } from './threadView'
import type { ConvEvent, ThreadKind } from './types'

const message = (login: string, body = 'hello', extra: Partial<ConvEvent> = {}) =>
  ({ kind: 'comment', actor: { login, kind: 'user' }, body, at: 't1', ...extra }) as ConvEvent

function view(kind: ThreadKind, messages: ConvEvent[] = [], extra: Partial<ThreadView> = {}): ThreadView {
  return {
    thread: {
      kind,
      path: kind === 'code' ? 'src/lib/icons.ts' : null,
      lineRange: kind === 'code' ? { start: null, end: 42 } : null,
    },
    messages,
    lastMessage: messages.at(-1) ?? null,
    lastFromOthers: messages.findLast(m => m.actor?.login !== 'me') ?? null,
    review: null,
    state: 'needs_you',
    awaitingSince: null,
    ...extra,
  } as ThreadView
}

const activity = (v: ThreadView) => threadActivity(v, 'me')

describe('threadActivity', () => {
  describe('review requests', () => {
    const request = (extra: Partial<ThreadView['reviewRequest']> = {}) => ({
      at: 't5',
      by: 'evan',
      again: false,
      ...extra,
    })
    const description = message('anna', 'What this does', { kind: 'description', at: 't0' })

    it('says who asked on the main thread, without repeating the description', () => {
      expect(activity(view('main', [description], { reviewRequest: request() }))).toEqual({
        kind: 'review_requested',
        text: 'evan requested your review',
        compactText: 'Main thread · evan requested your review',
        preview: '',
        at: 't5',
      })
    })

    it("says when it's a second look, previewing what was said since", () => {
      const reply = message('evan', 'Addressed everything', { at: 't4' })
      expect(activity(view('main', [description, reply], { reviewRequest: request({ again: true }) }))).toMatchObject({
        text: 'evan asked for your review again',
        preview: 'Addressed everything',
        at: 't5',
      })
    })

    it("makes no claim about who asked when that isn't known", () => {
      expect(activity(view('main', [], { reviewRequest: request({ by: null }) })).text).toBe(
        'Your review was requested',
      )
    })

    it("describes the thread as usual once it's no longer the viewer's turn", () => {
      expect(activity(view('main', [message('anna')], { state: 'done', reviewRequest: request() })).kind).toBe(
        'comment',
      )
    })
  })

  describe("the viewer's approved PR", () => {
    const approval = { stage: 'checks_failing' as const, at: 't5', by: 'lucy', headOid: 'h' }

    it('says who approved, and what is in the way', () => {
      expect(activity(view('main', [message('anna', 'thoughts?')], { mergeTurn: approval }))).toMatchObject({
        kind: 'approved',
        text: 'lucy approved · checks failing',
        compactText: 'Main thread · lucy approved · checks failing',
        preview: '',
        at: 't5',
      })
    })

    it('says only that it was approved once it can merge, which its PR already shows', () => {
      const ready = { ...approval, stage: 'ready' as const }
      expect(activity(view('main', [], { mergeTurn: ready })).text).toBe('lucy approved')
      expect(activity(view('main', [], { mergeTurn: { ...ready, by: null } })).text).toBe('Approved')
    })

    it('describes what someone said since the approval', () => {
      const asked = message('anna', 'one more question?', { at: 't6' })
      expect(activity(view('main', [asked], { mergeTurn: approval, lastFromOthers: asked })).text).toBe(
        'anna commented',
      )
    })

    it('goes back to the approval once the viewer has answered what was said since', () => {
      const asked = message('anna', 'one more question?', { at: 't6' })
      const answered = message('me', 'Sounds good', { at: 't7' })
      expect(activity(view('main', [asked, answered], { mergeTurn: approval })).text).toBe(
        'lucy approved · checks failing',
      )
    })

    it("describes the thread as usual when it isn't what puts it in the inbox", () => {
      expect(
        activity(view('main', [message('anna', 'thoughts?')], { mergeTurn: approval, state: 'waiting' })).text,
      ).not.toContain('approved')
    })
  })

  describe('reviews', () => {
    const review = (reviewState: string, body = '', login = 'evan') => {
      const event = message(login, body, { kind: 'review', reviewState })
      return view('review_summary', [event], { review: event })
    }

    it.each([
      ['APPROVED', 'approved', 'evan approved'],
      ['CHANGES_REQUESTED', 'changes_requested', 'evan requested changes'],
      ['COMMENTED', 'reviewed', 'evan reviewed'],
      ['DISMISSED', 'reviewed', 'evan reviewed'],
    ])('describes %s', (state, kind, text) => {
      expect(activity(review(state))).toMatchObject({ kind, text })
    })

    it('shows what the review said, and nothing without a comment', () => {
      expect(activity(review('APPROVED', 'For me that works')).preview).toBe('For me that works')
      expect(activity(review('APPROVED')).preview).toBe('')
    })

    it("covers a bot's review, which isn't a message", () => {
      const event = message('copilot', 'Looks fine', { kind: 'review', reviewState: 'COMMENTED', at: 't3' })
      expect(activity(view('review_summary', [], { review: event }))).toEqual({
        kind: 'reviewed',
        text: 'copilot reviewed',
        compactText: 'copilot reviewed',
        preview: 'Looks fine',
        at: 't3',
      })
    })

    it('says "you" for the viewer\'s own review', () => {
      expect(activity(review('APPROVED', '', 'ME')).text).toBe('You approved')
    })
  })

  it('says the code changed, whatever the last message was', () => {
    const thread = view('code', [message('evan', '@me look')], { state: 'addressed' })
    expect(activity(thread)).toMatchObject({
      kind: 'code_changed',
      text: 'Code changed in icons.ts:42',
      preview: '@me look',
    })
  })

  describe('messages', () => {
    it("reads as the viewer's own, even if it mentions them", () => {
      expect(activity(view('code', [message('ME', 'note to @me')]))).toMatchObject({
        kind: 'own',
        text: 'You commented in icons.ts:42',
      })
      expect(activity(view('code', [message('evan'), message('me')]))).toMatchObject({
        kind: 'own',
        text: 'You replied in icons.ts:42',
      })
    })

    it('calls out a mention', () => {
      expect(activity(view('code', [message('evan', 'thanks @me')]))).toMatchObject({
        kind: 'mention',
        text: 'evan mentioned you in icons.ts:42',
        preview: 'thanks @me',
      })
    })

    it("ignores an @login in code, which isn't a mention", () => {
      expect(activity(view('code', [message('evan', 'see `@me`')])).kind).toBe('comment')
    })

    it('tells a first comment from a reply', () => {
      expect(activity(view('code', [message('evan')]))).toMatchObject({
        kind: 'comment',
        text: 'evan commented in icons.ts:42',
      })
      expect(activity(view('code', [message('me'), message('evan')]))).toMatchObject({
        kind: 'reply',
        text: 'evan replied in icons.ts:42',
      })
    })

    it("doesn't count the description as something to reply to", () => {
      const description = message('evan', 'What this does', { kind: 'description' })
      expect(activity(view('main', [description, message('lucy')]))).toMatchObject({
        kind: 'comment',
        text: 'lucy commented',
      })
    })

    it('leaves the location out for a thread without one', () => {
      expect(activity(view('main', [message('evan')])).text).toBe('evan commented')
    })

    it('leaves the line out for a code thread without one', () => {
      const thread = view('code', [message('evan')])
      thread.thread.lineRange = null
      expect(activity(thread).text).toBe('evan commented in icons.ts')
    })

    it('copes with a deleted account', () => {
      expect(activity(view('main', [{ ...message('x'), actor: null }])).text).toBe('Someone commented')
    })
  })

  describe('compactText', () => {
    it('leads with the file on a code thread', () => {
      expect(activity(view('code', [message('me'), message('evan')])).compactText).toBe('icons.ts:42 · evan replied')
    })

    it('labels the main thread, which the sentence leaves out', () => {
      const thread = activity(view('main', [message('lucy', '@me look')]))
      expect(thread.compactText).toBe('Main thread · lucy mentioned you')
      expect(thread.text).toBe('lucy mentioned you')
    })

    it('leaves the line out for a code thread without one', () => {
      const thread = view('code', [message('evan')])
      thread.thread.lineRange = null
      expect(activity(thread).compactText).toBe('icons.ts · evan commented')
    })

    it("has no place for reviews, which aren't anywhere", () => {
      const event = message('evan', '', { kind: 'review', reviewState: 'APPROVED' })
      expect(activity(view('review_summary', [event], { review: event })).compactText).toBe('evan approved')
    })

    it('says the code changed, in both forms', () => {
      const thread = activity(view('code', [message('evan')], { state: 'addressed' }))
      expect(thread.text).toBe('Code changed in icons.ts:42')
      expect(thread.compactText).toBe('icons.ts:42 · Code changed')
    })
  })

  it('names a main thread with only the description plainly, in the PR’s own list', () => {
    const description = message('evan', 'What this does', { kind: 'description' })
    expect(activity(view('main', [description], { state: 'quiet' }))).toMatchObject({
      text: 'evan opened this PR',
      compactText: 'Main thread',
      compactPreview: '',
    })
    expect(activity(view('main', [description], { state: 'needs_you' })).compactPreview).toBeUndefined()
  })

  it('reads a PR with only a description as opened', () => {
    const description = message('evan', 'What this does', { kind: 'description' })
    expect(activity(view('main', [description]))).toMatchObject({
      kind: 'opened',
      text: 'evan opened this PR',
      preview: 'What this does',
    })
  })

  it('has something to say about an empty thread', () => {
    expect(activity(view('main'))).toMatchObject({ kind: 'none', text: 'No messages yet', preview: '', at: null })
  })
})
