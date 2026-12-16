import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { uploadPlaceholder } from '@core/compose/attachments'
import { editKey, newEditDraft } from '@core/drafts/drafts'
import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, draft, fileChange, me, pr, snapshot } from '@core/testing/builders'
import { boot, SAVE_DELAY_MS } from './harness/driver'
import { addDraftToDb, addRepoToDb, addSnapshotToDb, createWorld } from './harness/world'

const STATS = { additions: 3, deletions: 1, changedFiles: 1 }
const BIGGER_DIFF = { ...STATS, additions: 9 }

/** The viewer's PR, with a thread Anna wrote in, so there's something to reply to. */
async function worldWithThread() {
  const world = createWorld()
  const pullRequest = pr(1, { title: 'Fix login', author: me, stats: STATS })
  const thread = codeThread(pullRequest, 'T1')
  const main = codeThread(pullRequest, 'main', {
    key: `${pullRequest.key}:main`,
    kind: 'main',
    remoteId: pullRequest.nodeId,
    path: null,
    lineRange: null,
  })
  const seeded = snapshot(pullRequest, {
    threads: [thread, main],
    events: [comment(thread.key, pullRequest.key, anna, '2025-12-31T10:00:00Z', 'Why?')],
  })
  world.github.seed(seeded)
  await addRepoToDb(world, 'o/r')
  return { world, pullRequest, thread, main, seeded }
}

describe('autosave', () => {
  it('typing is saved after a short pause, not before', async () => {
    const { world, thread } = await worldWithThread()
    let app = await boot(world)

    app.type(thread.key, 'Not yet')
    await app.passTime(SAVE_DELAY_MS - 1)
    app = await app.restart()
    expect(app.draftText(thread.key)).toBeNull()

    app.type(thread.key, 'Saved')
    await app.passTime(SAVE_DELAY_MS)
    app = await app.restart()
    expect(app.draftText(thread.key)).toBe('Saved')
  })

  it('emptying the editor deletes a plain draft but keeps a review', async () => {
    const { world, thread } = await worldWithThread()
    let app = await boot(world)

    app.type(thread.key, 'Plain')
    await app.passTime(SAVE_DELAY_MS)
    app.type(thread.key, '')
    await app.passTime(SAVE_DELAY_MS)
    app = await app.restart()
    expect(app.draftText(thread.key)).toBeNull()

    app.type(thread.key, 'A review')
    await app.setReview(thread.key, 'request_changes')
    await app.passTime(SAVE_DELAY_MS)
    app.type(thread.key, '')
    await app.passTime(SAVE_DELAY_MS)
    app = await app.restart()
    expect(app.draftText(thread.key)).toBe('')
  })
})

describe('sending', () => {
  it('sending a reply posts once and removes the draft', async () => {
    const { world, thread } = await worldWithThread()
    const app = await boot(world)
    app.type(thread.key, 'On it')

    expect(await app.send(thread.key)).toBe(true)
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(world.github.writes).toEqual([{ method: 'replyToThread', args: [thread.remoteId, 'On it', null] }])
    expect(app.draftText(thread.key)).toBeNull()
    expect((await app.restart()).draftText(thread.key)).toBeNull()
  })

  it('a sent reply shows before the next sync', async () => {
    const { world, thread } = await worldWithThread()
    const app = await boot(world)
    app.type(thread.key, 'On it')

    await app.send(thread.key)

    expect(app.conversation(thread.key)).toEqual([
      { author: 'anna', body: 'Why?', sending: false },
      { author: 'me', body: 'On it', sending: false },
    ])
  })

  it('a sent reply shows at once, before GitHub answers', async () => {
    const { world, thread } = await worldWithThread()
    const app = await boot(world)
    const release = world.github.holdNext('replyToThread')
    app.type(thread.key, 'Thanks')
    await app.passTime(SAVE_DELAY_MS)

    expect(await app.send(thread.key)).toBe(true)

    expect(app.conversation(thread.key).at(-1)).toEqual({ author: 'me', body: 'Thanks', sending: true })
    expect(app.draftStatus(thread.key)).toEqual({ status: 'sending', error: null })

    release()
    await app.settle()

    expect(app.conversation(thread.key).filter(m => m.body === 'Thanks')).toEqual([
      { author: 'me', body: 'Thanks', sending: false },
    ])
    expect(app.draftStatus(thread.key)).toBeNull()
  })

  it('a failed send puts the text back with the error, and Retry sends it', async () => {
    const { world, thread } = await worldWithThread()
    const app = await boot(world)
    app.type(thread.key, 'On it')
    world.github.failNext('replyToThread', new Error('GitHub is down'))

    expect(await app.send(thread.key)).toBe(true)
    await app.settle()

    expect(app.draftText(thread.key)).toBe('On it')
    expect(app.draftStatus(thread.key)).toEqual({ status: 'failed', error: 'GitHub is down' })
    expect(app.conversation(thread.key)).toEqual([{ author: 'anna', body: 'Why?', sending: false }])
    expect(world.toasts.map(toast => toast.title)).toEqual(['Couldn’t send your reply: GitHub is down'])
    expect(world.toasts.map(toast => toast.actions?.map(action => action.label))).toEqual([['Retry', 'Open']])
    expect(world.github.writes).toEqual([])

    await app.chooseOnToast('Retry')
    await app.settle()

    expect(world.github.writes).toEqual([{ method: 'replyToThread', args: [thread.remoteId, 'On it', null] }])
    expect(app.draftStatus(thread.key)).toBeNull()
  })

  it('Retry sends what was typed just before it', async () => {
    const { world, thread } = await worldWithThread()
    const app = await boot(world)
    app.type(thread.key, 'On it')
    world.github.failNext('replyToThread', new Error('GitHub is down'))
    await app.send(thread.key)

    app.type(thread.key, 'On it now')
    await app.chooseOnToast('Retry')

    expect(world.github.writes).toEqual([{ method: 'replyToThread', args: [thread.remoteId, 'On it now', null] }])
  })

  it('emptying the box while a reply sends leaves its draft alone', async () => {
    const { world, thread } = await worldWithThread()
    const app = await boot(world)
    const release = world.github.holdNext('replyToThread')
    app.type(thread.key, 'Thanks')
    await app.send(thread.key)

    app.type(thread.key, '')
    await app.passTime(SAVE_DELAY_MS)
    expect(app.draftStatus(thread.key)).toEqual({ status: 'sending', error: null })
    release()
    await app.settle()

    expect(world.github.writes).toEqual([{ method: 'replyToThread', args: [thread.remoteId, 'Thanks', null] }])
  })

  it('another thread can be replied to while one is sending', async () => {
    const { world, thread, main } = await worldWithThread()
    const app = await boot(world)
    const release = world.github.holdNext('replyToThread')
    app.type(thread.key, 'Thanks')
    await app.send(thread.key)

    app.type(main.key, 'And a word on the whole PR')
    expect(await app.send(main.key)).toBe(true)

    expect(app.conversation(thread.key).at(-1)).toEqual({ author: 'me', body: 'Thanks', sending: true })
    expect(app.conversation(main.key).at(-1)).toEqual({
      author: 'me',
      body: 'And a word on the whole PR',
      sending: true,
    })

    release()
    await app.settle()

    expect(world.github.writes.map(write => write.method)).toEqual(['replyToThread', 'addComment'])
  })

  it('adding to a review, then submitting at once, submits the review it started', async () => {
    const { world, pullRequest, thread, main } = await worldWithThread()
    const app = await boot(world)
    const release = world.github.holdNext('startPendingReview')
    app.type(thread.key, 'Part of my review')
    await app.send(thread.key, 'review')

    await app.setReview(main.key, 'approve')
    await app.send(main.key)
    release()
    await app.settle()

    expect(world.github.writes.map(write => write.method)).toEqual([
      'startPendingReview',
      'replyToThread',
      'submitReview',
    ])
    expect(world.github.writes[2]!.args).toEqual([pullRequest.nodeId, 'approve', '', `review:${pullRequest.nodeId}`])
  })

  it('a reply GitHub already has shows once, while its re-read is out', async () => {
    const { world, pullRequest, thread } = await worldWithThread()
    const app = await boot(world)
    const releaseRead = world.github.holdNext('fetchPulls')
    app.type(thread.key, 'Thanks')
    await app.send(thread.key)
    expect(world.github.writes.map(write => write.method)).toEqual(['replyToThread'])

    // So the sync reads the PR again, with the reply in it.
    world.github.updatePullRequest(pullRequest.key, { updatedAt: '2026-01-01T00:00:10Z' })
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.conversation(thread.key).filter(m => m.body === 'Thanks')).toEqual([
      { author: 'me', body: 'Thanks', sending: false },
    ])

    releaseRead()
    await app.settle()
  })

  it('a reply sent into a review goes into a pending review', async () => {
    const { world, pullRequest, thread } = await worldWithThread()
    const app = await boot(world)
    app.type(thread.key, 'Part of my review')

    expect(await app.send(thread.key, 'review')).toBe(true)

    expect(world.github.writes).toEqual([
      { method: 'startPendingReview', args: [pullRequest.nodeId] },
      { method: 'replyToThread', args: [thread.remoteId, 'Part of my review', `review:${pullRequest.nodeId}`] },
    ])
  })

  it('a reply to a review summary is linked to it, also after a restart', async () => {
    const world = createWorld()
    const pullRequest = pr(1, { title: 'Fix login', author: me, stats: STATS })
    const summary = codeThread(pullRequest, 'R1', { key: `${pullRequest.key}:r:R1`, kind: 'review_summary' })
    world.github.seed(
      snapshot(pullRequest, {
        threads: [summary],
        events: [
          {
            ...comment(summary.key, pullRequest.key, anna, '2025-12-31T10:00:00Z', 'Needs work'),
            kind: 'review',
            reviewState: 'CHANGES_REQUESTED',
          },
        ],
      }),
    )
    await addRepoToDb(world, 'o/r')
    let app = await boot(world)
    expect(app.inbox().map(row => row.threadKey)).toEqual([summary.key])
    app.type(summary.key, 'Fixed it')

    // GitHub can't be read again, so the reply never reaches the stored PR and only the link answers the review.
    for (let i = 0; i < 3; i++) world.github.failNext('fetchPulls', new Error('offline'))
    expect(await app.send(summary.key)).toBe(true)

    expect(world.github.writes).toEqual([{ method: 'addComment', args: [pullRequest.nodeId, 'Fixed it'] }])
    expect(app.inbox()).toEqual([])
    app = await app.restart()
    expect(app.inbox()).toEqual([])
    expect(app.waiting().map(row => row.threadKey)).toEqual([summary.key])
  })

  it('a draft on the main thread posts as a comment', async () => {
    const { world, pullRequest, main } = await worldWithThread()
    const app = await boot(world)
    app.type(main.key, 'A word on the whole PR')

    expect(await app.send(main.key)).toBe(true)

    expect(world.github.writes).toEqual([
      { method: 'addComment', args: [pullRequest.nodeId, 'A word on the whole PR'] },
    ])
    expect(app.draftText(main.key)).toBeNull()
    expect(app.conversation(main.key)).toEqual([{ author: 'me', body: 'A word on the whole PR', sending: false }])
  })

  it('submitting a review posts it with its verdict', async () => {
    const { world, pullRequest, main } = await worldWithThread()
    const app = await boot(world)
    app.type(main.key, 'Looks good')
    await app.setReview(main.key, 'approve')

    expect(await app.send(main.key)).toBe(true)

    expect(world.github.writes).toEqual([
      { method: 'submitReview', args: [pullRequest.nodeId, 'approve', 'Looks good', null] },
    ])
    expect(app.draftText(main.key)).toBeNull()
  })

  it('resolve-on-send resolves after posting', async () => {
    const { world, thread } = await worldWithThread()
    const app = await boot(world)
    app.type(thread.key, 'Fixed')
    await app.setResolveOnSend(thread.key, true)

    await app.send(thread.key)

    expect(world.github.writes).toEqual([
      { method: 'replyToThread', args: [thread.remoteId, 'Fixed', null] },
      { method: 'setThreadResolved', args: [thread.remoteId, true] },
    ])
  })
})

describe('a draft while it sends', () => {
  it('sending it twice at once starts it once', async () => {
    const { world, thread } = await worldWithThread()
    const app = await boot(world)
    app.type(thread.key, 'Thanks')

    const started = await Promise.all([app.send(thread.key), app.send(thread.key)])

    expect(started.filter(Boolean)).toHaveLength(1)
    expect(world.github.writes).toEqual([{ method: 'replyToThread', args: [thread.remoteId, 'Thanks', null] }])
  })

  it('changing its verdict while it waits its turn doesn’t change the review that goes out', async () => {
    const { world, pullRequest, thread, main } = await worldWithThread()
    const app = await boot(world)
    const release = world.github.holdNext('replyToThread')
    app.type(thread.key, 'Thanks')
    await app.send(thread.key)
    app.type(main.key, 'Looks good')
    await app.setReview(main.key, 'approve')
    await app.send(main.key)

    await app.setReview(main.key, 'request_changes')
    release()
    await app.settle()

    expect(world.github.writes[1]).toEqual({
      method: 'submitReview',
      args: [pullRequest.nodeId, 'approve', 'Looks good', null],
    })
  })

  it('ticking Resolve when sent while it waits its turn doesn’t resolve the thread', async () => {
    const { world, pullRequest, thread, main } = await worldWithThread()
    const app = await boot(world)
    const release = world.github.holdNext('addComment')
    app.type(main.key, 'A word on the whole PR')
    await app.send(main.key)
    app.type(thread.key, 'Thanks')
    await app.send(thread.key)

    await app.setResolveOnSend(thread.key, true)
    release()
    await app.settle()

    expect(world.github.writes).toEqual([
      { method: 'addComment', args: [pullRequest.nodeId, 'A word on the whole PR'] },
      { method: 'replyToThread', args: [thread.remoteId, 'Thanks', null] },
    ])
  })

  it('discarding it leaves it to go out', async () => {
    const { world, thread } = await worldWithThread()
    const app = await boot(world)
    const release = world.github.holdNext('replyToThread')
    app.type(thread.key, 'Thanks')
    await app.send(thread.key)

    await app.discard(thread.key)
    expect(app.draftStatus(thread.key)).toEqual({ status: 'sending', error: null })
    release()
    await app.settle()

    expect(world.github.writes).toEqual([{ method: 'replyToThread', args: [thread.remoteId, 'Thanks', null] }])
  })
})

describe('the drafts a person keeps', () => {
  it('discarding a draft removes it, also after a restart', async () => {
    const { world, thread } = await worldWithThread()
    let app = await boot(world)
    app.type(thread.key, 'Never mind')
    await app.passTime(SAVE_DELAY_MS)

    await app.discard(thread.key)
    expect(app.draftText(thread.key)).toBeNull()
    app = await app.restart()

    expect(app.draftText(thread.key)).toBeNull()
  })

  it('the drafts folder lists drafts with text, newest first', async () => {
    const { world, thread, main } = await worldWithThread()
    const app = await boot(world)
    app.type(thread.key, 'First')
    await app.passTime(SAVE_DELAY_MS)
    app.type(main.key, 'Second')
    await app.passTime(SAVE_DELAY_MS)

    expect(app.draftsFolder()).toEqual([main.key, thread.key])
  })
})

describe('waiting for a push', () => {
  /** A draft queued while the PR's head was `h1`. */
  async function queuedDraft() {
    const setup = await worldWithThread()
    const app = await boot(setup.world)
    app.type(setup.thread.key, 'Done in the next push')
    await app.queueForPush(setup.thread.key)
    return { ...setup, app }
  }

  it('a draft queued for the next push prompts once the PR’s head moves', async () => {
    const { world, pullRequest, app } = await queuedDraft()
    expect(app.pushPrompts()).toEqual([])

    world.github.push(pullRequest.key, 'h2', undefined, BIGGER_DIFF)
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.pushPrompts()).toEqual([{ prKey: pullRequest.key, count: 1, looksLikeRestack: false }])
    expect(world.github.writes).toEqual([])
  })

  it('taking a draft out of the queue means no prompt for it', async () => {
    const { world, pullRequest, thread, app } = await queuedDraft()

    await app.unqueue(thread.key)
    world.github.push(pullRequest.key, 'h2', undefined, BIGGER_DIFF)
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.pushPrompts()).toEqual([])
  })

  it('a push with the same diff size reads as a restack and auto-send holds', async () => {
    const { world, pullRequest, app } = await queuedDraft()
    await app.setAutoSend(true)

    world.github.push(pullRequest.key, 'h2')
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.pushPrompts()).toEqual([{ prKey: pullRequest.key, count: 1, looksLikeRestack: true }])
    expect(world.github.writes).toEqual([])
  })

  it('with auto-send on, a real push sends queued drafts by itself', async () => {
    const { world, pullRequest, thread, app } = await queuedDraft()
    await app.setAutoSend(true)

    world.github.push(pullRequest.key, 'h2', undefined, BIGGER_DIFF)
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(world.github.writes).toEqual([
      { method: 'replyToThread', args: [thread.remoteId, 'Done in the next push', null] },
    ])
    expect(app.pushPrompts()).toEqual([])
    expect(app.draftText(thread.key)).toBeNull()
  })

  it('sending the prompt posts the queued drafts', async () => {
    const { world, pullRequest, thread, app } = await queuedDraft()
    world.github.push(pullRequest.key, 'h2', undefined, BIGGER_DIFF)
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.sendPrompt(pullRequest.key)

    expect(world.github.writes).toEqual([
      { method: 'replyToThread', args: [thread.remoteId, 'Done in the next push', null] },
    ])
    expect(app.pushPrompts()).toEqual([])
    expect(app.draftText(thread.key)).toBeNull()
  })

  /** Queued in the code thread first, then on the main thread. */
  async function twoQueuedDrafts() {
    const setup = await queuedDraft()
    await setup.app.passTime(SAVE_DELAY_MS)
    setup.app.type(setup.main.key, 'And a word on the whole PR')
    await setup.app.queueForPush(setup.main.key)
    return setup
  }

  it('sending the prompt posts its drafts oldest first', async () => {
    const { world, pullRequest, app } = await twoQueuedDrafts()
    world.github.push(pullRequest.key, 'h2', undefined, BIGGER_DIFF)
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.sendPrompt(pullRequest.key)

    expect(world.github.writes.map(write => write.method)).toEqual(['replyToThread', 'addComment'])
  })

  it('with auto-send on, each queued draft is posted once, oldest first', async () => {
    const { world, pullRequest, app } = await twoQueuedDrafts()
    await app.setAutoSend(true)

    world.github.push(pullRequest.key, 'h2', undefined, BIGGER_DIFF)
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(world.github.writes.map(write => write.method)).toEqual(['replyToThread', 'addComment'])
    expect(app.promptSendFailures()).toBeNull()
  })

  it('with auto-send on, a queued draft that fails is sent only once', async () => {
    const { world, pullRequest, main, app } = await twoQueuedDrafts()
    await app.setAutoSend(true)
    world.github.failNext('addComment', new Error('GitHub is down'))

    world.github.push(pullRequest.key, 'h2', undefined, BIGGER_DIFF)
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(world.github.calls('addComment')).toBe(1)
    expect(app.draftStatus(main.key)).toEqual({ status: 'failed', error: 'GitHub is down' })
  })

  it('dismissing a prompt keeps the drafts queued for the push after', async () => {
    const { world, pullRequest, thread, app } = await queuedDraft()
    world.github.push(pullRequest.key, 'h2', undefined, BIGGER_DIFF)
    await app.passTime(FOCUSED_INTERVAL_MS)

    await app.dismissPrompt(pullRequest.key)

    expect(app.pushPrompts()).toEqual([])
    expect(app.draftText(thread.key)).toBe('Done in the next push')

    world.github.push(pullRequest.key, 'h3', undefined, { ...STATS, additions: 12 })
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(app.pushPrompts()).toEqual([{ prKey: pullRequest.key, count: 1, looksLikeRestack: false }])
    expect(world.github.writes).toEqual([])
  })
})

describe('a draft cut off mid-send', () => {
  /** The app died after it began sending `On it`, at the pinned start of time. */
  async function interruptedDraft({ posted }: { posted: boolean }) {
    const { world, pullRequest, thread, seeded } = await worldWithThread()
    await addSnapshotToDb(world, seeded)
    await addDraftToDb(
      world,
      draft(thread.key, pullRequest.key, { body: 'On it', status: 'sending', sendingAt: '2026-01-01T00:00:00Z' }),
    )
    if (posted)
      world.github.updatePullRequest(pullRequest.key, {}, [
        comment(thread.key, pullRequest.key, me, '2026-01-01T00:00:00Z', 'On it'),
      ])
    return { world, thread }
  }

  it('is finished, not re-posted, when the comment made it', async () => {
    const { world, thread } = await interruptedDraft({ posted: true })

    const app = await boot(world)

    expect(world.github.writes).toEqual([])
    expect(app.draftText(thread.key)).toBeNull()
    expect(app.conversation(thread.key).map(m => m.body)).toEqual(['Why?', 'On it'])
  })

  it('becomes failed when the comment isn’t there', async () => {
    const { world, thread } = await interruptedDraft({ posted: false })

    const app = await boot(world)

    expect(world.github.writes).toEqual([])
    expect(app.draftStatus(thread.key)).toEqual({
      status: 'failed',
      error: 'The app closed while sending this, and it doesn’t look like it was posted. Check, then send again.',
    })
  })

  it('becomes failed when GitHub can’t be reached', async () => {
    const { world, thread } = await interruptedDraft({ posted: true })
    world.github.failNext('fetchPulls', new Error('offline'))

    const app = await boot(world)

    expect(world.github.writes).toEqual([])
    expect(app.draftStatus(thread.key)).toEqual({
      status: 'failed',
      error:
        'The app closed while sending this, and GitHub can’t be reached to check. Look on GitHub before sending again.',
    })
  })
})

describe('new comments', () => {
  const lines = { subject: 'lines' as const, side: 'new' as const, startSide: 'new' as const, start: 3, end: 3 }

  it('a new comment survives a restart and lists in Drafts', async () => {
    const { world } = await worldWithThread()
    let app = await boot(world)
    await app.openFiles(1)

    const key = await app.startComment('a.ts', lines)
    app.typeComment(key, 'Rename this?')
    await app.passTime(SAVE_DELAY_MS)
    app = await app.restart()

    expect(app.draftsFolder()).toContain(key)
    expect(app.draftText(key)).toBe('Rename this?')
  })

  it('a new comment sends as its own thread, against the head', async () => {
    const { world, pullRequest } = await worldWithThread()
    const app = await boot(world)
    await app.openFiles(1)
    const key = await app.startComment('a.ts', lines)
    app.typeComment(key, 'Rename this?')

    expect(await app.sendComment(key)).toBe(true)

    expect(world.github.writes).toEqual([
      {
        method: 'postReviewComment',
        args: ['o/r', 1, { path: 'a.ts', place: lines, commit: pullRequest.headOid }, 'Rename this?'],
      },
    ])
    expect(app.draftText(key)).toBeNull()
  })

  it('a new comment shows on its line at once', async () => {
    const { world, thread } = await worldWithThread()
    const app = await boot(world)
    await app.openFiles(1)
    const key = await app.startComment('a.ts', lines)
    app.typeComment(key, 'Rename this?')
    const release = world.github.holdNext('postReviewComment')

    expect(await app.sendComment(key)).toBe(true)

    expect(app.fileThreads('a.ts')).toEqual([thread.key, key])

    release()
    await app.settle()

    const shown = app.fileThreads('a.ts')
    expect(shown).toHaveLength(2)
    expect(shown).not.toContain(key)
  })

  it('start review with a new comment', async () => {
    const { world, pullRequest } = await worldWithThread()
    const app = await boot(world)
    await app.openFiles(1)
    const key = await app.startComment('a.ts', { subject: 'file' })
    app.typeComment(key, 'Split this file?')

    await app.sendComment(key, 'review')

    expect(world.github.writes.map(w => w.method)).toEqual(['startPendingReview', 'addReviewThread'])
    expect(world.github.writes[1]!.args).toEqual([
      `review:${pullRequest.nodeId}`,
      { path: 'a.ts', place: { subject: 'file' }, commit: pullRequest.headOid },
      'Split this file?',
    ])
  })

  it('a new comment in a review is a pending thread, until the review is submitted', async () => {
    const { world, main } = await worldWithThread()
    const app = await boot(world)
    await app.openFiles(1)
    const key = await app.startComment('a.ts', { subject: 'file' })
    app.typeComment(key, 'Split this file?')
    await app.sendComment(key, 'review')
    await app.settle()

    const own = app.fileThreads('a.ts').at(-1)!
    expect(app.threadState(own)).toBe('pending')
    expect(app.isUnread(own)).toBe(false)
    expect(app.conversationTab().listed).toContain(own)
    expect([...app.inbox(), ...app.waiting()].map(t => t.threadKey)).not.toContain(own)

    await app.markDone(own)
    expect(app.threadState(own)).toBe('pending')

    await app.setReview(main.key, 'comment')
    await app.send(main.key)
    await app.settle()
    expect(app.threadState(own)).toBe('waiting')
  })

  it('deleting the only comment of a pending thread takes the thread away', async () => {
    const { world } = await worldWithThread()
    const app = await boot(world)
    await app.openFiles(1)
    const key = await app.startComment('a.ts', { subject: 'file' })
    app.typeComment(key, 'Split this file?')
    await app.sendComment(key, 'review')
    await app.settle()
    const own = app.fileThreads('a.ts').at(-1)!
    const [message] = app.threadMessages(own)

    await app.deleteMessage(own, message!)

    expect(app.fileThreads('a.ts')).not.toContain(own)
    expect(app.pendingReviewComments()).toEqual([])
  })
})

describe('opening a new comment from Drafts', () => {
  it('opening a new-comment draft goes to its file, on Remote', async () => {
    const { world } = await worldWithThread()
    world.github.setFiles('o/r#1', [fileChange('a.ts'), fileChange('b.ts')])
    const app = await boot(world)
    await app.openFiles(1)
    const key = await app.startComment('b.ts', { subject: 'file' })
    app.typeComment(key, 'Split this file?')
    await app.passTime(SAVE_DELAY_MS)
    await app.select('drafts')

    await app.openDraft(key)

    expect(app.prTab()).toBe('files')
    expect(app.selectedFile()).toBe('b.ts')
    expect(app.fileSource()).toBe('remote')
  })
})

describe('resolve when sent', () => {
  it('unticking it on a reply with no text leaves no draft behind', async () => {
    const { world, thread } = await worldWithThread()
    const app = await boot(world)

    await app.setResolveOnSend(thread.key, true)
    expect(app.draftStatus(thread.key)).not.toBeNull()
    await app.setResolveOnSend(thread.key, false)

    expect(app.draftStatus(thread.key)).toBeNull()
  })
})

describe('edit drafts', () => {
  const remote = { kind: 'issue_comment' as const, id: 'IC1', can: { edit: true, delete: true, react: true } }

  /** The viewer's own comment on the main thread, which they can edit. */
  async function worldWithMyComment() {
    const setup = await worldWithThread()
    const mine = { ...comment(setup.main.key, setup.pullRequest.key, me, '2025-12-31T11:00:00Z', 'Old'), remote }
    const seeded = { ...setup.seeded, events: [...setup.seeded.events, mine] }
    setup.world.github.seed(seeded)
    return { ...setup, seeded, mine, key: `${setup.pullRequest.key}:edit:${mine.id}` }
  }

  it('an edit is autosaved, survives a restart and is listed with its thread marked', async () => {
    const { world, main, mine, key } = await worldWithMyComment()
    let app = await boot(world)

    app.typeEdit(main.key, mine.id, 'New')
    await app.passTime(SAVE_DELAY_MS)
    app = await app.restart()

    expect(app.draftText(key)).toBe('New')
    expect(app.draftsFolder()).toContain(key)
    expect(app.threadDraftStatus(main.key)).toBe('held')
  })

  it('typing the original back removes it, and emptying keeps it', async () => {
    const { world, main, mine, key } = await worldWithMyComment()
    const app = await boot(world)

    app.typeEdit(main.key, mine.id, 'New')
    await app.passTime(SAVE_DELAY_MS)
    app.typeEdit(main.key, mine.id, 'Old')
    await app.passTime(SAVE_DELAY_MS)
    expect(app.draftText(key)).toBeNull()

    app.typeEdit(main.key, mine.id, 'New')
    await app.passTime(SAVE_DELAY_MS)
    app.typeEdit(main.key, mine.id, '')
    await app.passTime(SAVE_DELAY_MS)
    expect(app.draftText(key)).toBe('')
    expect(app.draftsFolder()).toContain(key)
  })

  it('a saved edit shows at once', async () => {
    const { world, main, mine } = await worldWithMyComment()
    const app = await boot(world)
    const release = world.github.holdNext('editMessage')
    app.typeEdit(main.key, mine.id, 'New')

    expect(await app.saveEdit(main.key, mine.id)).toBe(true)

    expect(app.conversation(main.key).map(m => m.body)).toEqual(['New'])

    release()
    await app.settle()

    expect(world.github.writes).toEqual([{ method: 'editMessage', args: [remote, 'New'] }])
    expect(app.conversation(main.key).map(m => m.body)).toEqual(['New'])
  })

  it('saving writes the edit and removes the draft', async () => {
    const { world, main, mine, key } = await worldWithMyComment()
    const app = await boot(world)
    app.typeEdit(main.key, mine.id, 'New')

    expect(await app.saveEdit(main.key, mine.id)).toBe(true)

    expect(world.github.writes).toEqual([{ method: 'editMessage', args: [remote, 'New'] }])
    expect(app.draftText(key)).toBeNull()
  })

  it('the card won’t overwrite a change made on GitHub, but the editor will', async () => {
    const { world, main, mine, key, seeded } = await worldWithMyComment()
    const app = await boot(world)
    app.typeEdit(main.key, mine.id, 'New')
    await app.passTime(SAVE_DELAY_MS)
    world.github.seed({ ...seeded, events: seeded.events.map(e => (e.id === mine.id ? { ...e, body: 'Theirs' } : e)) })

    // Only GitHub's copy, read at its turn, knows of the change.
    expect(await app.sendDraftNow(key)).toBe(true)
    await app.settle()
    expect(app.draftStatus(key)).toEqual({
      status: 'failed',
      error: 'This changed on GitHub since you started editing.',
    })
    expect(world.github.writes).toEqual([])

    expect(await app.saveEdit(main.key, mine.id)).toBe(true)
    expect(world.github.writes).toEqual([{ method: 'editMessage', args: [remote, 'New'] }])
  })

  it('sending again before the failed send is read again keeps the new send going', async () => {
    const { world, main, mine, key } = await worldWithMyComment()
    const app = await boot(world)
    world.github.failNext('editMessage', new Error('boom'))
    // An edit reads the PR before its call. The first send's read goes through; the read after it fails, and the
    // second send's own read, wait.
    world.github.holdNext('fetchPulls')()
    const releaseReadAfterFailure = world.github.holdNext('fetchPulls')
    const releaseSecondRead = world.github.holdNext('fetchPulls')
    app.typeEdit(main.key, mine.id, 'New')
    await app.saveEdit(main.key, mine.id)
    expect(app.draftStatus(key)).toEqual({ status: 'failed', error: 'boom' })

    expect(await app.saveEdit(main.key, mine.id)).toBe(true)
    releaseReadAfterFailure()
    await app.settle()
    expect(app.draftStatus(key)).toEqual({ status: 'sending', error: null })

    releaseSecondRead()
    await app.settle()
    expect(world.github.writes).toEqual([{ method: 'editMessage', args: [remote, 'New'] }])
    expect(app.draftText(key)).toBeNull()
  })

  it('an upload that finishes after its editor closed lands in the edit draft', async () => {
    const { world, main, mine, key } = await worldWithMyComment()
    const app = await boot(world)
    const placeholder = uploadPlaceholder('shot.png', 'u1')
    app.typeEdit(main.key, mine.id, `See ${placeholder}`)

    await app.finishUpload(key, placeholder, '![shot.png](https://img/1)')

    expect(app.draftText(key)).toBe('See ![shot.png](https://img/1)')
  })

  it('opening an edit draft opens its thread at the message', async () => {
    const { world, main, mine, key } = await worldWithMyComment()
    const app = await boot(world)
    app.typeEdit(main.key, mine.id, 'New')
    await app.passTime(SAVE_DELAY_MS)
    await app.select('drafts')

    await app.openDraft(key)

    expect(app.place().threadKey).toBe(main.key)
    expect(app.openedMessage()).toBe(mine.id)
  })

  it('a thread with only an edit draft is stepped to', async () => {
    const { world, main, thread, mine } = await worldWithMyComment()
    const app = await boot(world)
    app.type(thread.key, 'Reply there')
    app.typeEdit(main.key, mine.id, 'New')
    await app.passTime(SAVE_DELAY_MS)
    await app.select('drafts')

    await app.stepDraft('next')
    const first = app.place().threadKey
    await app.stepDraft('next')

    expect(new Set([first, app.place().threadKey])).toEqual(new Set([main.key, thread.key]))
  })

  it('a thread with a reply and an edit draft is stepped to once', async () => {
    const { world, main, thread, mine } = await worldWithMyComment()
    const app = await boot(world)
    app.type(thread.key, 'Reply there')
    app.type(main.key, 'Reply here')
    app.typeEdit(main.key, mine.id, 'New')
    await app.passTime(SAVE_DELAY_MS)
    await app.select('drafts')

    await app.stepDraft('next')
    const first = app.place().threadKey
    await app.stepDraft('next')
    const second = app.place().threadKey
    await app.stepDraft('next')

    expect(new Set([first, second])).toEqual(new Set([main.key, thread.key]))
    expect(app.place().threadKey).toBe(second)
  })

  async function interruptedEdit({ landed }: { landed: boolean }) {
    const setup = await worldWithMyComment()
    const { world, seeded, mine, main, pullRequest } = setup
    await addSnapshotToDb(world, seeded)
    const edit = { messageId: mine.id, remote, threadKey: main.key, original: 'Old' }
    await addDraftToDb(world, {
      ...newEditDraft(pullRequest.key, edit, '2026-01-01T00:00:00Z'),
      body: 'New',
      status: 'sending',
      sendingAt: '2026-01-01T00:00:00Z',
    })
    if (landed)
      world.github.seed({ ...seeded, events: seeded.events.map(e => (e.id === mine.id ? { ...e, body: 'New' } : e)) })
    return setup
  }

  it('an edit interrupted after it landed is finished without saving again', async () => {
    const { world, key } = await interruptedEdit({ landed: true })

    const app = await boot(world)

    expect(world.github.writes).toEqual([])
    expect(app.draftText(key)).toBeNull()
  })

  it('an edit interrupted before it landed is saved', async () => {
    const { world, key } = await interruptedEdit({ landed: false })

    const app = await boot(world)

    expect(world.github.writes).toEqual([{ method: 'editMessage', args: [remote, 'New'] }])
    expect(app.draftText(key)).toBeNull()
  })
})

describe('writing a description', () => {
  const key = editKey('o/r#1', 'o/r#1:description')

  it('saving creates the description and removes the draft', async () => {
    const { world, main } = await worldWithThread()
    const app = await boot(world)

    app.typeNewDescription(1, 'About')
    expect(await app.saveEdit(main.key, 'o/r#1:description')).toBe(true)

    expect(world.github.writes).toEqual([
      {
        method: 'editMessage',
        args: [{ kind: 'pull', id: 'n1', can: { edit: true, delete: false, react: false } }, 'About'],
      },
    ])
    expect(app.draftText(key)).toBeNull()
  })

  it('an unfinished one is a draft that opens in the main conversation', async () => {
    const { world, main } = await worldWithThread()
    const app = await boot(world)

    app.typeNewDescription(1, 'About')
    await app.passTime(SAVE_DELAY_MS)
    expect(app.draftsFolder()).toContain(key)

    await app.openDraft(key)
    expect(app.place().threadKey).toBe(main.key)
  })
})
