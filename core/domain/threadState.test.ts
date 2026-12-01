import { describe, expect, it } from 'vitest'
import type { MergeStage } from './approval'
import {
  DEFAULT_POLICY,
  deriveState,
  hasGraphiteComment,
  isMessage,
  seenActors,
  type StateContext,
} from './threadState'
import type { Actor, ConvEvent, PullSnapshot, ThreadRecord, Viewer } from './types'

const viewer: Viewer = { login: 'me', teams: [] }
const me: Actor = { login: 'me', kind: 'user' }
const anna: Actor = { login: 'anna', kind: 'user' }
const bot: Actor = { login: 'cursor', kind: 'bot' }

function thread(extra: Partial<ThreadRecord> = {}): ThreadRecord {
  return {
    key: 'T',
    prKey: 'o/r#1',
    kind: 'code',
    remoteId: 'T',
    isResolved: false,
    isOutdated: false,
    path: 'a.ts',
    lineRange: null,
    diffHunk: null,
    can: { reply: true, resolve: true, unresolve: false },
    url: '',
    ...extra,
  }
}

let nextId = 0
const say = (actor: Actor | null, at: string, body = 'hi', extra: Partial<ConvEvent> = {}): ConvEvent => ({
  id: `e${nextId++}`,
  kind: 'comment',
  prKey: 'o/r#1',
  threadKey: 'T',
  at,
  actor,
  body,
  ...extra,
})
const push = (at: string, kind: 'push' | 'force_push' = 'push'): ConvEvent => ({
  id: `p${nextId++}`,
  kind,
  prKey: 'o/r#1',
  at,
  actor: anna,
})

function snap(events: ConvEvent[], author: Actor | null = anna): PullSnapshot {
  return {
    pr: {
      key: 'o/r#1',
      nodeId: 'n',
      repo: 'o/r',
      number: 1,
      title: '',
      url: '',
      author,
      isDraft: false,
      isCrossRepository: false,
      baseRef: 'main',
      baseOid: 'base',
      headRef: 'x',
      headOid: 'x',
      createdAt: '',
      updatedAt: '',
      assignees: [],
      labels: [],
      reviewRequests: [],
      status: 'open',
      merged: false,
      stats: null,
      signals: null,
    },
    threads: [],
    events,
    detailUpdatedAt: null,
    pushActivity: [],
    pushActivityHead: null,
  }
}

const state = (
  events: ConvEvent[],
  {
    author = anna,
    t = thread(),
    ctx = {},
  }: { author?: Actor | null; t?: ThreadRecord; ctx?: Partial<StateContext> } = {},
) => deriveState(snap(events, author), t, { viewer, ...ctx }).state

describe('the spec table', () => {
  it('needs you: someone wrote after the viewer, who participates', () => {
    expect(state([say(me, 't1'), say(anna, 't2')])).toBe('needs_you')
  })

  it('needs you: the viewer authored the PR, even without having spoken', () => {
    expect(state([say(anna, 't1')], { author: me })).toBe('needs_you')
  })

  it('needs you: mentioned by someone', () => {
    expect(state([say(anna, 't1', 'cc @me')])).toBe('needs_you')
  })

  it("still needs you with a reply pending in the viewer's review", () => {
    expect(state([say(me, 't1'), say(anna, 't2'), say(me, 't3', 'ok', { pending: true })])).toBe('needs_you')
  })

  it('waiting: the viewer wrote last', () => {
    expect(state([say(anna, 't1'), say(me, 't2')])).toBe('waiting')
  })

  it("waiting: a reply sent from this app, where GitHub can't link it", () => {
    const t = thread({ kind: 'review_summary' })
    expect(state([say(anna, 't1', 'cc @me')], { t, ctx: { sentReplyAt: 't2' } })).toBe('waiting')
  })

  it('needs you again when someone answers that app-sent reply', () => {
    const t = thread({ kind: 'review_summary' })
    expect(state([say(anna, 't1'), say(anna, 't3')], { t, ctx: { sentReplyAt: 't2' } })).toBe('needs_you')
  })

  it('addressed: outdated and nobody wrote since the push', () => {
    expect(state([say(anna, 't1'), push('t2')], { author: me, t: thread({ isOutdated: true }) })).toBe('addressed')
  })

  it('resolved: GitHub says so', () => {
    expect(state([say(anna, 't1')], { author: me, t: thread({ isResolved: true }) })).toBe('resolved')
  })

  it('quiet: not author, participant or mentioned', () => {
    expect(state([say(anna, 't1', 'hello @ben')])).toBe('quiet')
  })
})

describe('outdated threads: the newer message wins', () => {
  const outdated = thread({ isOutdated: true })

  it('someone writing after the push means needs you', () => {
    expect(state([say(anna, 't1'), push('t2'), say(anna, 't3')], { author: me, t: outdated })).toBe('needs_you')
  })

  it('the viewer writing after the push means waiting', () => {
    expect(state([say(anna, 't1'), push('t2'), say(me, 't3')], { author: me, t: outdated })).toBe('waiting')
  })

  it('a reviewer sees their own thread as addressed once the author pushed', () => {
    expect(state([say(me, 't1'), push('t2')], { t: outdated })).toBe('addressed')
  })

  it('a force-push counts as a push', () => {
    expect(state([say(anna, 't1'), push('t2', 'force_push')], { author: me, t: outdated })).toBe('addressed')
  })

  it('treats a message at the same moment as the push as before it', () => {
    expect(state([say(anna, 't2'), push('t2')], { author: me, t: outdated })).toBe('addressed')
  })

  it('without a known push, the message decides rather than hiding the thread', () => {
    expect(state([say(anna, 't1')], { author: me, t: outdated })).toBe('needs_you')
  })

  it('stays quiet for an uninvolved viewer', () => {
    expect(state([say(anna, 't1'), push('t2')], { t: outdated })).toBe('quiet')
  })

  it("a thread that isn't outdated ignores pushes", () => {
    expect(state([say(anna, 't1'), push('t2')], { author: me })).toBe('needs_you')
  })
})

describe('overrides', () => {
  const override = { state: 'done' as const, at: 't5' }

  it('beat derived state, including GitHub resolving', () => {
    expect(state([say(anna, 't1')], { author: me, ctx: { override } })).toBe('done')
    const reopened = { state: 'needs_you' as const, at: 't5' }
    expect(state([say(anna, 't1')], { author: me, t: thread({ isResolved: true }), ctx: { override: reopened } })).toBe(
      'needs_you',
    )
  })

  it('give way to GitHub when marked done, since resolved is the stronger fact', () => {
    const derived = deriveState(snap([say(anna, 't1')], me), thread({ isResolved: true }), { viewer, override })
    expect(derived).toMatchObject({ state: 'resolved', reason: 'Resolved on GitHub.' })
  })

  it('return to done when the thread is unresolved with nothing newer', () => {
    expect(state([say(anna, 't1')], { author: me, t: thread({ isResolved: false }), ctx: { override } })).toBe('done')
  })

  it('stop applying once a new message arrives', () => {
    expect(state([say(anna, 't6')], { author: me, ctx: { override } })).toBe('needs_you')
  })

  it('survive a message from the same moment and a push', () => {
    expect(state([say(anna, 't5'), push('t9')], { author: me, ctx: { override } })).toBe('done')
  })

  it('apply on a thread with no messages', () => {
    expect(state([], { ctx: { override } })).toBe('done')
  })

  it("are not cleared by a bot in the main conversation, which doesn't count", () => {
    const t = thread({ kind: 'main' })
    expect(state([say(bot, 't9')], { author: me, t, ctx: { override } })).toBe('done')
  })
})

describe('bots and ignored people', () => {
  it('bot code review counts', () => {
    expect(state([say(bot, 't1')], { author: me })).toBe('needs_you')
  })

  it("bot comments in the main conversation don't", () => {
    expect(state([say(bot, 't1')], { author: me, t: thread({ kind: 'main' }) })).toBe('quiet')
  })

  it("bot review summaries don't", () => {
    expect(state([say(bot, 't1')], { author: me, t: thread({ kind: 'review_summary' }) })).toBe('quiet')
  })

  it("a bot speaking after the viewer doesn't reopen the main conversation", () => {
    expect(state([say(me, 't1'), say(bot, 't2')], { author: me, t: thread({ kind: 'main' }) })).toBe('waiting')
  })

  it('ignored logins never count, in any spelling', () => {
    const ctx = { policy: { ...DEFAULT_POLICY, ignoredLogins: ['ANNA'] } }
    expect(state([say(anna, 't1')], { author: me, ctx })).toBe('quiet')
  })

  describe('bots the viewer listed', () => {
    const ctx = { policy: { ...DEFAULT_POLICY, countedBots: ['CURSOR'] } }

    it.each(['main', 'review_summary'] as const)('count in a %s thread, in any spelling', kind => {
      expect(state([say(bot, 't1')], { author: me, t: thread({ kind }), ctx })).toBe('needs_you')
    })

    it('leave other bots out', () => {
      const other: Actor = { login: 'ci', kind: 'bot' }
      expect(state([say(other, 't1')], { author: me, t: thread({ kind: 'main' }), ctx })).toBe('quiet')
    })

    it("still don't count if they're ignored too", () => {
      const both = { policy: { ...ctx.policy, ignoredLogins: ['cursor'] } }
      expect(state([say(bot, 't1')], { author: me, t: thread({ kind: 'main' }), ctx: both })).toBe('quiet')
    })

    it("still don't count for automated comments", () => {
      const stack = say(bot, 't1', 'see utm_source=stack-comment')
      expect(state([stack], { author: me, t: thread({ kind: 'main' }), ctx })).toBe('quiet')
    })
  })
})

describe('edge cases', () => {
  it("hidden comments don't count", () => {
    expect(state([say(me, 't1'), say(anna, 't2', 'x', { minimized: true })])).toBe('waiting')
  })

  it('compares logins without regard to case', () => {
    const viewerUpper: Actor = { login: 'ME', kind: 'user' }
    expect(state([say(viewerUpper, 't1')])).toBe('waiting')
  })

  it('tolerates deleted accounts', () => {
    expect(state([say(null, 't1')], { author: me })).toBe('needs_you')
    expect(state([say(anna, 't1')], { author: null })).toBe('quiet')
  })

  it("an empty thread on the viewer's own PR is quiet, not waiting", () => {
    expect(state([], { author: me, t: thread({ kind: 'main' }) })).toBe('quiet')
  })

  it("the viewer's own description isn't them taking a turn", () => {
    const description = say(me, 't0', 'my PR', { kind: 'description' })
    expect(state([description], { author: me, t: thread({ kind: 'main' }) })).toBe('quiet')
  })

  it("someone else's description mentioning the viewer needs them", () => {
    const description = say(anna, 't0', 'please look @me', { kind: 'description' })
    expect(state([description], { t: thread({ kind: 'main' }) })).toBe('needs_you')
  })

  it("someone else's description alone stays quiet", () => {
    const description = say(anna, 't0', 'just a PR', { kind: 'description' })
    expect(state([description], { t: thread({ kind: 'main' }) })).toBe('quiet')
  })

  it("events on other threads don't count", () => {
    expect(state([say(anna, 't1', 'hi', { threadKey: 'OTHER' })], { author: me })).toBe('quiet')
  })

  it('sorts by time rather than trusting the order they arrived in', () => {
    expect(state([say(anna, 't2'), say(me, 't1')])).toBe('needs_you')
  })
})

describe("comments tools post under a person's account", () => {
  const stackList =
    '* **#16932** <a href="https://app.graphite.com/github/pr/o/r/16932?utm_source=stack-comment-icon">x</a>'
  const mergeWarning =
    '> [!WARNING]\n> <b>This pull request is not mergeable via GitHub because a downstack PR is open. Once'
  const main = thread({ kind: 'main' })

  it.each([[stackList], [mergeWarning]])("don't count as the viewer waiting: %s", body => {
    expect(state([say(me, 't1', body)], { author: me, t: main })).toBe('quiet')
  })

  it.each([[stackList], [mergeWarning]])("don't count as someone else needing the viewer: %s", body => {
    expect(state([say(anna, 't1', body)], { author: me, t: main })).toBe('quiet')
  })

  it("don't hide real comments around them", () => {
    expect(state([say(me, 't1', stackList), say(anna, 't2', 'thoughts?')], { author: me, t: main })).toBe('needs_you')
    expect(state([say(anna, 't1', 'thoughts?'), say(me, 't2', stackList)], { author: me, t: main })).toBe('needs_you')
  })

  it("don't answer a review summary", () => {
    const summary = thread({ kind: 'review_summary' })
    const tool = say(me, 't2', stackList, { threadKey: 'o/r#1:main' })
    const s = snap([say(anna, 't1'), tool], me)
    s.threads = [thread({ key: 'o/r#1:main', kind: 'main' }), summary]
    expect(deriveState(s, summary, { viewer }).state).toBe('needs_you')
  })
})

describe('reviews as taking a turn', () => {
  const review = (actor: Actor, at: string, reviewState = 'APPROVED', extra: Partial<ConvEvent> = {}) =>
    say(actor, at, 'text', { kind: 'review', reviewState, ...extra })
  const main = thread({ kind: 'main', key: 'o/r#1:main' })
  const onMain = { threadKey: 'o/r#1:main' }

  it("someone else's review doesn't change the main thread's state, though it shows there", () => {
    const answered = say(me, 't1', 'hi', onMain)
    expect(
      state([answered, review(anna, 't2', 'CHANGES_REQUESTED', { threadKey: 'o/r#1:r:R' })], { author: me, t: main }),
    ).toBe('waiting')
  })

  it("the viewer's approval needs no reply and is quiet", () => {
    const summary = thread({ kind: 'review_summary' })
    expect(state([review(me, 't1')], { t: summary })).toBe('quiet')
  })

  it("the viewer's other reviews do wait on an answer", () => {
    const summary = thread({ kind: 'review_summary' })
    expect(state([review(me, 't1', 'COMMENTED')], { t: summary })).toBe('waiting')
    expect(state([review(me, 't1', 'CHANGES_REQUESTED')], { t: summary })).toBe('waiting')
  })

  it("someone else's approval with text still needs the PR author", () => {
    const summary = thread({ kind: 'review_summary' })
    expect(state([review(anna, 't1')], { author: me, t: summary })).toBe('needs_you')
  })

  it("someone else's approval with text goes quiet once the PR author answers, not waiting", () => {
    const summary = thread({ kind: 'review_summary' })
    const result = deriveState(snap([review(anna, 't1'), say(me, 't2', 'thanks', onMain)], me), summary, { viewer })
    expect(result.state).toBe('quiet')
    expect(result.reason).toContain('@anna approved')
  })

  it("an approval without text has nothing to answer, even on the viewer's PR", () => {
    const summary = thread({ kind: 'review_summary' })
    const approved = say(anna, 't1', '  ', { kind: 'review', reviewState: 'APPROVED' })
    const result = deriveState(snap([approved], me), summary, { viewer })
    expect(result.state).toBe('quiet')
    expect(result.reason).toContain('@anna approved')
    expect(result.awaitingSince).toBeNull()
  })

  it('a request for changes without text still needs the PR author', () => {
    const summary = thread({ kind: 'review_summary' })
    const requested = say(anna, 't1', '', { kind: 'review', reviewState: 'CHANGES_REQUESTED' })
    expect(state([requested], { author: me, t: summary })).toBe('needs_you')
  })

  it('a dismissed review is quiet, whoever wrote it and whatever it says', () => {
    const summary = thread({ kind: 'review_summary' })
    expect(state([review(anna, 't1', 'DISMISSED')], { author: me, t: summary })).toBe('quiet')
    expect(state([review(me, 't1', 'DISMISSED')], { t: summary })).toBe('quiet')
  })

  describe('a later verdict from the same reviewer', () => {
    const first = thread({ kind: 'review_summary', key: 'first' })
    const second = thread({ kind: 'review_summary', key: 'second' })
    const earlier = (reviewState = 'COMMENTED') => review(anna, 't1', reviewState, { threadKey: 'first' })

    it.each(['COMMENTED', 'CHANGES_REQUESTED'])('approving settles an earlier %s review', reviewState => {
      const events = [earlier(reviewState), review(anna, 't2', 'APPROVED', { threadKey: 'second' })]
      const result = deriveState(snap(events, me), first, { viewer })
      expect(result.state).toBe('quiet')
      expect(result.reason).toContain('@anna approved after this')
    })

    it('an approval with no thread of its own settles it too', () => {
      const events = [earlier(), review(anna, 't2', 'APPROVED', { threadKey: undefined, body: '' })]
      expect(state(events, { author: me, t: first })).toBe('quiet')
    })

    it("leaves the approval's own text needing the author", () => {
      const events = [earlier(), review(anna, 't2', 'APPROVED', { threadKey: 'second' })]
      expect(state(events, { author: me, t: second })).toBe('needs_you')
    })

    it("another reviewer's approval settles nothing", () => {
      const events = [
        earlier(),
        review(bot, 't2', 'APPROVED', { threadKey: undefined }),
        review({ login: 'ben', kind: 'user' }, 't3', 'APPROVED', { threadKey: undefined }),
      ]
      expect(state(events, { author: me, t: first })).toBe('needs_you')
    })

    it('an approval before the review settles nothing', () => {
      const events = [review(anna, 't0', 'APPROVED', { threadKey: undefined }), earlier()]
      expect(state(events, { author: me, t: first })).toBe('needs_you')
    })

    it('asking for changes after approving takes it back', () => {
      const events = [
        earlier(),
        review(anna, 't2', 'APPROVED', { threadKey: undefined }),
        review(anna, 't3', 'CHANGES_REQUESTED', { threadKey: 'second' }),
      ]
      expect(state(events, { author: me, t: first })).toBe('needs_you')
    })

    it('a dismissed approval settles nothing', () => {
      const events = [earlier(), review(anna, 't2', 'DISMISSED', { threadKey: undefined })]
      expect(state(events, { author: me, t: first })).toBe('needs_you')
    })

    it('a comment after the approval leaves the approval standing', () => {
      const events = [
        earlier(),
        review(anna, 't2', 'APPROVED', { threadKey: undefined }),
        review(anna, 't3', 'COMMENTED', { threadKey: 'second' }),
      ]
      expect(state(events, { author: me, t: first })).toBe('quiet')
      expect(state(events, { author: me, t: second })).toBe('needs_you')
    })

    it("settles the viewer's own earlier review", () => {
      const events = [
        review(me, 't1', 'COMMENTED', { threadKey: 'first' }),
        review(me, 't2', 'APPROVED', { threadKey: undefined }),
      ]
      expect(deriveState(snap(events), first, { viewer }).reason).toContain('You approved after this')
    })

    it('still leaves a manual state in charge', () => {
      const events = [earlier(), review(anna, 't2', 'APPROVED', { threadKey: undefined })]
      expect(state(events, { author: me, t: first, ctx: { override: { state: 'done', at: 't9' } } })).toBe('done')
    })
  })

  it('reviewing after a main-thread comment counts as answering it', () => {
    const events = [
      say(me, 't1', 'x', onMain),
      say(anna, 't2', 'x', onMain),
      review(me, 't3', 'APPROVED', { threadKey: undefined }),
    ]
    expect(state(events, { t: main })).toBe('waiting')
  })

  it('reviewing before the comment does not', () => {
    const events = [
      say(me, 't1', 'x', onMain),
      review(me, 't2', 'APPROVED', { threadKey: undefined }),
      say(anna, 't3', 'x', onMain),
    ]
    expect(state(events, { t: main })).toBe('needs_you')
  })

  it("replying in a code thread doesn't answer the main one, though GitHub files the reply as a review", () => {
    const code = thread()
    const events = [
      say(anna, 't1', 'x', onMain),
      say(anna, 't2', 'inline question'),
      say(me, 't3', 'inline answer'),
      review(me, 't3', 'COMMENTED', { threadKey: undefined, body: '' }),
    ]
    const s = { ...snap(events, me), threads: [main, code] }
    expect(deriveState(s, main, { viewer }).state).toBe('needs_you')
    expect(deriveState(s, code, { viewer }).state).toBe('waiting')
  })

  it("reviewing doesn't answer a code thread, which has its own replies", () => {
    const events = [say(anna, 't1'), review(me, 't2', 'APPROVED', { threadKey: undefined })]
    expect(state(events, { author: me })).toBe('needs_you')
  })
})

describe('review summaries, which GitHub has no reply for', () => {
  const summary = thread({ kind: 'review_summary' })

  it('a bot summary stays quiet even after the viewer comments elsewhere', () => {
    const later = say(me, 't2', 'x', { threadKey: 'o/r#1:main' })
    expect(state([say(bot, 't1'), later], { author: me, t: summary })).toBe('quiet')
  })

  it('count a later comment in the main conversation as the answer', () => {
    const answer = say(me, 't2', 'thanks', { threadKey: 'o/r#1:main' })
    expect(state([say(anna, 't1'), answer], { author: me, t: summary })).toBe('waiting')
  })

  it("don't count an earlier one", () => {
    const earlier = say(me, 't0', 'hello', { threadKey: 'o/r#1:main' })
    expect(state([say(anna, 't1'), earlier], { author: me, t: summary })).toBe('needs_you')
  })

  it("other kinds of thread don't borrow from the main conversation", () => {
    const elsewhere = say(me, 't2', 'x', { threadKey: 'o/r#1:main' })
    expect(state([say(anna, 't1'), elsewhere], { author: me })).toBe('needs_you')
  })
})

describe('asking for a review again', () => {
  const review = (actor: Actor, at: string, reviewState: string, threadKey?: string) =>
    say(actor, at, 'text', { kind: 'review', reviewState, threadKey })
  const first = thread({ kind: 'review_summary', key: 'first' })
  const second = thread({ kind: 'review_summary', key: 'second' })
  const main = thread({ kind: 'main', key: 'o/r#1:main' })
  const derive = (
    events: ConvEvent[],
    t: ThreadRecord,
    extra: Partial<PullSnapshot> = {},
    ctx: Partial<StateContext> = {},
  ) => deriveState({ ...snap(events), ...extra }, t, { viewer, ...ctx })
  const askedAgain = (at: string, by = 'anna') => ({ reviewRequestedAt: { me: at }, reviewRequestedBy: { me: by } })

  describe('of the viewer', () => {
    const changes = review(me, 't1', 'CHANGES_REQUESTED', 'first')

    it("stays waiting on the viewer's request for changes until the author does something", () => {
      expect(derive([changes], first).state).toBe('waiting')
    })

    it('makes it addressed once they ask again', () => {
      expect(derive([changes], first, askedAgain('t2'))).toMatchObject({
        state: 'addressed',
        reason: '@anna asked for your review again.',
      })
    })

    it('ignores a request from before the review', () => {
      expect(derive([changes], first, askedAgain('t0')).state).toBe('waiting')
    })

    it('hands over to a newer request for changes, which waits in turn', () => {
      const again = review(me, 't3', 'CHANGES_REQUESTED', 'second')
      expect(derive([changes, again], first, askedAgain('t2')).state).toBe('quiet')
      expect(derive([changes, again], second, askedAgain('t2')).state).toBe('waiting')
    })

    it("doesn't hand over to a lone inline comment, which isn't a new review", () => {
      const inline = say(me, 't3', '', { kind: 'review', reviewState: 'COMMENTED' })
      expect(derive([changes, inline], first).state).toBe('waiting')
    })

    it('settles it with an approval', () => {
      expect(derive([changes, review(me, 't3', 'APPROVED')], first, askedAgain('t2')).state).toBe('quiet')
    })
  })

  describe('by the viewer, of a reviewer on their PR', () => {
    const changes = review(anna, 't1', 'CHANGES_REQUESTED', 'first')
    const asked = (at: string, by = 'me') => ({ reviewRequestedAt: { anna: at }, reviewRequestedBy: { anna: by } })
    const ofMine = (events: ConvEvent[], extra: Partial<PullSnapshot>) =>
      deriveState({ ...snap(events, me), ...extra }, first, { viewer })

    it("counts as the viewer's answer", () => {
      expect(ofMine([changes], asked('t2'))).toMatchObject({
        state: 'waiting',
        reason: 'You asked for their review again.',
      })
    })

    it("doesn't when someone else asked", () => {
      expect(ofMine([changes], asked('t2', 'ben')).state).toBe('needs_you')
    })

    it("doesn't when the request came before the review", () => {
      expect(ofMine([changes], asked('t0')).state).toBe('needs_you')
    })
  })

  describe('on the main thread, where the viewer reviews', () => {
    const request = { at: 't5', by: 'anna' }

    it('needs the viewer even when they wrote last', () => {
      const events = [say(anna, 't1', 'x', { threadKey: main.key }), say(me, 't2', 'x', { threadKey: main.key })]
      expect(derive(events, main, {}, { reviewRequest: request })).toMatchObject({
        state: 'needs_you',
        reason: '@anna requested your review.',
        awaitingSince: 't5',
      })
    })

    it('waits from the earlier of the request and what was said', () => {
      const events = [say(me, 't1', 'x', { threadKey: main.key }), say(anna, 't3', 'x', { threadKey: main.key })]
      expect(derive(events, main, {}, { reviewRequest: request }).awaitingSince).toBe('t3')
    })

    it('needs a viewer who otherwise has no part in the PR', () => {
      expect(derive([], main, {}, { reviewRequest: { at: 't5', by: null } }).reason).toBe('Your review was requested.')
    })

    it('brings back a thread marked done before it', () => {
      expect(derive([], main, {}, { reviewRequest: request, override: { state: 'done', at: 't4' } }).state).toBe(
        'needs_you',
      )
      expect(derive([], main, {}, { reviewRequest: request, override: { state: 'done', at: 't6' } }).state).toBe('done')
    })

    it("is only the main thread's", () => {
      expect(derive([say(anna, 't1')], thread(), {}, { reviewRequest: request }).state).toBe('quiet')
    })
  })
})

describe('reviewing joins the main thread', () => {
  const main = thread({ kind: 'main', key: 'o/r#1:main' })
  const onMain = { threadKey: main.key }
  const description = say(anna, 't0', 'What this does', { kind: 'description', ...onMain })
  const review = (at: string, reviewState = 'APPROVED', extra: Partial<ConvEvent> = {}) =>
    say(me, at, '', { kind: 'review', reviewState, threadKey: 'o/r#1:r:R', ...extra })
  const derive = (events: ConvEvent[]) => deriveState(snap(events), main, { viewer })

  it("so what the author says after the viewer's review needs them", () => {
    for (const reviewState of ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED']) {
      expect(
        derive([
          description,
          review('t1', reviewState, { body: 'Some thoughts' }),
          say(anna, 't2', 'Good point, changed it', onMain),
        ]),
      ).toMatchObject({
        state: 'needs_you',
        reason: '@anna wrote after your review.',
        awaitingSince: 't2',
      })
    }
  })

  it('but stays quiet, not waiting, until someone writes after it', () => {
    expect(derive([description, review('t1')])).toMatchObject({
      state: 'quiet',
      reason: 'Nobody has written here since your review.',
    })
    expect(derive([description, say(anna, 't1', 'before', onMain), review('t2')]).state).toBe('quiet')
  })

  it('leaves bots in the main thread out of it', () => {
    expect(derive([description, review('t1'), say(bot, 't2', 'Storybook deployed', onMain)]).state).toBe('quiet')
  })

  it("doesn't count a lone inline comment, which only files an empty review around it", () => {
    const wrapper = review('t1', 'COMMENTED', { threadKey: undefined })
    expect(derive([description, wrapper, say(anna, 't2', 'hi', onMain)]).state).toBe('quiet')
  })

  it("doesn't count a review nobody has seen yet", () => {
    expect(
      derive([description, review('t1', 'COMMENTED', { pending: true }), say(anna, 't2', 'hi', onMain)]).state,
    ).toBe('quiet')
  })

  it("leaves code threads the viewer isn't in alone", () => {
    expect(deriveState(snap([review('t1'), say(anna, 't2')]), thread(), { viewer }).state).toBe('quiet')
  })
})

describe("the viewer's approved PR", () => {
  const main = thread({ kind: 'main', key: 'o/r#1:main' })
  const summary = thread({ kind: 'review_summary', key: 'o/r#1:r:R' })
  const approvedWithText = say(anna, 't2', 'nice work', {
    kind: 'review',
    reviewState: 'APPROVED',
    threadKey: summary.key,
  })
  const approval = (stage: MergeStage, at = 't2'): Partial<StateContext> => ({
    approved: true,
    mergeTurn: { stage, at },
  })
  const derive = (events: ConvEvent[], t: ThreadRecord, ctx: Partial<StateContext> = {}) =>
    deriveState(snap(events, me), t, { viewer, ...ctx })

  it('puts the main thread in the inbox, whoever wrote last', () => {
    const events = [say(me, 't3', 'merging soon', { threadKey: main.key })]
    expect(derive(events, main, approval('ready'))).toMatchObject({
      state: 'needs_you',
      reason: 'Approved and checks pass, so it’s ready to merge.',
      awaitingSince: 't2',
    })
    expect(derive([], main, approval('checks_failing')).reason).toBe('Approved, but checks are failing.')
    expect(derive([], main, approval('conflicts')).reason).toBe('Approved, but it has conflicts to resolve.')
  })

  it("leaves the main thread alone when it isn't the viewer's move yet", () => {
    expect(derive([], main, { approved: true }).state).toBe('quiet')
  })

  it('stays done until a newer approval', () => {
    expect(derive([], main, { ...approval('ready'), override: { state: 'done', at: 't3' } }).state).toBe('done')
    expect(derive([], main, { ...approval('ready', 't4'), override: { state: 'done', at: 't3' } }).state).toBe(
      'needs_you',
    )
  })

  it("needs no reply to an approval's text once the PR is approved, whatever stage it's at", () => {
    expect(derive([approvedWithText], summary).state).toBe('needs_you')
    for (const ctx of [approval('ready'), { approved: true }]) {
      expect(derive([approvedWithText], summary, ctx)).toMatchObject({
        state: 'quiet',
        reason: 'Your PR is approved, so this needs no reply.',
      })
    }
  })

  it('leaves code threads alone', () => {
    expect(derive([say(anna, 't1')], thread(), approval('ready')).state).toBe('needs_you')
  })
})

describe('inbox ordering and reasons', () => {
  const derive = (events: ConvEvent[], t = thread()) => deriveState(snap(events, me), t, { viewer })

  it('awaitingSince is the first message not yet answered', () => {
    expect(derive([say(anna, 't1'), say(me, 't2'), say(anna, 't3'), say(anna, 't4')]).awaitingSince).toBe('t3')
  })

  it('is empty when nothing is awaited', () => {
    expect(derive([say(me, 't1')]).awaitingSince).toBeNull()
  })

  it('every state explains itself', () => {
    const reasons = [
      derive([say(anna, 't1')]),
      derive([say(me, 't1')]),
      derive([say(anna, 't1'), push('t2')], thread({ isOutdated: true })),
      derive([], thread({ isResolved: true })),
      derive([]),
      deriveState(snap([]), thread(), { viewer, override: { state: 'done', at: 't5' } }),
    ]
    for (const r of reasons) expect(r.reason.length).toBeGreaterThan(0)
    expect(new Set(reasons.map(r => r.state)).size).toBe(6)
  })

  it('names who wrote', () => {
    expect(derive([say(anna, 't1')]).reason).toContain('@anna')
  })
})

describe('isMessage', () => {
  it('rejects pushes', () => {
    expect(isMessage(push('t'), thread())).toBe(false)
  })
})

describe('hasGraphiteComment', () => {
  const comment = (body: string) => ({ kind: 'comment', body }) as ConvEvent

  it('spots either form of the stack comment', () => {
    expect(
      hasGraphiteComment({
        events: [comment('<a href="https://app.graphite.com/x?utm_source=stack-comment-icon">x</a>')],
      }),
    ).toBe(true)
    expect(hasGraphiteComment({ events: [comment('not mergeable via GitHub because a downstack PR is open')] })).toBe(
      true,
    )
  })

  it("isn't fooled by ordinary comments or other kinds of event", () => {
    expect(hasGraphiteComment({ events: [comment('We should try Graphite')] })).toBe(false)
    expect(
      hasGraphiteComment({ events: [{ kind: 'description', body: 'utm_source=stack-comment' } as ConvEvent] }),
    ).toBe(false)
  })
})

describe('seenActors', () => {
  it('lists each author once, by login, whatever the case', () => {
    const shouting: Actor = { login: 'Anna', kind: 'user' }
    expect(seenActors([snap([say(bot, 't1'), say(anna, 't2')]), snap([say(shouting, 't3')])])).toEqual([shouting, bot])
  })

  it('skips events without an author', () => {
    expect(seenActors([snap([say(null, 't1')])])).toEqual([])
  })
})
