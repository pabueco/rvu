import { describe, expect, it } from 'vitest'
import type { Actor, ConvEvent } from '@core/domain/types'
import { FOCUSED_INTERVAL_MS } from '@core/sync/schedule'
import { anna, codeThread, comment, fileChange, me, pr, snapshot } from '@core/testing/builders'
import { boot } from './harness/driver'
import { CHECKOUT, checkoutWith, reviewedPr } from './harness/reviewedPr'
import { addRepoToDb, createWorld } from './harness/world'

/**
 * PR 1 by anna, reviewed on `h1`, pushed to `h2`, which changed the code under T1 and changed b.ts.
 * anna replied on T1 after the push, so it waits on the viewer. T9, on c.ts, which no push touched,
 * is open with the viewer speaking last, so it's never a step.
 */
async function reviewedThenAnswered(world = createWorld()) {
  const { theirs, thread, seeded } = reviewedPr(1, 'h1', 'h2')
  const t9 = codeThread(theirs, 'T9', { path: 'c.ts', originalRange: { start: 1, end: 1 } })
  const annaReplied = comment(thread.key, theirs.key, anna, '2025-12-31T12:00:00Z')
  const askedOnC = comment(t9.key, theirs.key, me, '2025-12-31T10:30:00Z')
  // The conversation, which the review step's reply box writes in.
  const main = codeThread(theirs, 'main', {
    key: `${theirs.key}:main`,
    kind: 'main',
    remoteId: theirs.nodeId,
    path: null,
    lineRange: null,
  })
  world.github.seed({
    ...seeded,
    threads: [...seeded.threads, t9, main],
    events: [...seeded.events, annaReplied, askedOnC],
  })
  world.github.setFiles(theirs.key, [fileChange('a.ts'), fileChange('b.ts')])

  return { world, theirs, t1: thread.key, t9: t9.key, main: main.key, annaReplied: annaReplied.id }
}

/** As `reviewedThenAnswered`, without anna's reply: T1's code changed, and nothing waits on the viewer. */
async function reviewedThenReworked() {
  const world = createWorld()
  const { theirs, thread, seeded } = reviewedPr(1, 'h1', 'h2')
  const t9 = codeThread(theirs, 'T9', { path: 'c.ts', originalRange: { start: 1, end: 1 } })
  const askedOnC = comment(t9.key, theirs.key, me, '2025-12-31T10:30:00Z')
  world.github.seed({ ...seeded, threads: [...seeded.threads, t9], events: [...seeded.events, askedOnC] })
  world.github.setFiles(theirs.key, [fileChange('a.ts'), fileChange('b.ts')])
  await checkoutWith(world, ['h1', 'h2'], { h2: [fileChange('b.ts')] })

  return { world, t1: thread.key, t9: t9.key }
}

async function catchingUp() {
  const setup = await reviewedThenAnswered()
  await checkoutWith(setup.world, ['h1', 'h2'], { h2: [fileChange('b.ts')] })
  const app = await boot(setup.world)

  return { ...setup, app }
}

const keys = (app: Awaited<ReturnType<typeof boot>>) => app.catchUp()?.steps.map(step => step.key)
const stepOf = (app: Awaited<ReturnType<typeof boot>>, key: string) => app.catchUp()?.steps.find(s => s.key === key)

describe('catch up', () => {
  it('starts on the first unchecked step and lists the card’s groups', async () => {
    const { app, t1 } = await catchingUp()

    await app.startCatchUp(1)

    expect(app.prTab()).toBe('catch_up')
    expect(keys(app)).toEqual([`thread:${t1}`, 'file:b.ts', 'review'])
    expect(app.catchUp()?.current).toBe(`thread:${t1}`)
    expect(app.catchUpCount()).toBe(2)
  })

  it('a thread step opens at the message that waits on you', async () => {
    const { app, t1, annaReplied } = await catchingUp()
    await app.startCatchUp(1)
    expect(app.catchUp()?.openedAt).toBe(annaReplied)

    // Read by now, so it opens at the newest message, which is still anna's.
    await app.moveInCatchUp('next')
    await app.moveInCatchUp({ key: `thread:${t1}` })

    expect(app.catchUp()?.openedAt).toBe(annaReplied)
  })

  it('moving never changes anything', async () => {
    const { app, world, t1, t9 } = await catchingUp()
    await app.openPr(1)
    await app.markUnread(t1)
    const t9Unread = app.isUnread(t9)
    const { seenHeads } = await import('~/composables/workspace/state')
    await app.startCatchUp(1)
    const seenBefore = structuredClone(seenHeads.value)
    const writesBefore = world.github.writes.length

    await app.moveInCatchUp('next')
    await app.moveInCatchUp('previous')
    await app.moveInCatchUp({ key: 'review' })

    expect(app.catchUp()?.current).toBe('review')
    expect(app.isResolved(t1)).toBe(false)
    expect(app.files()).toContainEqual({ path: 'b.ts', seen: 'unseen' })
    expect(app.draftText(t1)).toBeNull()
    expect(app.draftsFolder()).toEqual([])
    expect(seenHeads.value).toEqual(seenBefore)
    expect(world.github.writes.length).toBe(writesBefore)
    // Showing a comment step reads it, as opening a thread anywhere does.
    expect(app.isUnread(t1)).toBe(false)
    expect(app.isUnread(t9)).toBe(t9Unread)
    expect(app.catchUp()?.steps.map(step => step.read)).toEqual([true, true, true])
  })

  it('a file marked seen checks its step and stays current', async () => {
    const { app } = await catchingUp()
    await app.startCatchUp(1, 'files')
    expect(app.catchUp()?.current).toBe('file:b.ts')

    await app.toggleSeen('b.ts')

    expect(stepOf(app, 'file:b.ts')?.checked).toBe(true)
    expect(app.catchUp()?.current).toBe('file:b.ts')
    expect(app.catchUpCount()).toBe(1)
  })

  it('a reply checks the step and keeps it listed', async () => {
    const { app, t1 } = await catchingUp()
    await app.startCatchUp(1)
    const count = app.catchUpCount()

    app.type(t1, 'Fixed now, thanks')
    await app.send(t1)
    await app.settle()
    await app.passTime(FOCUSED_INTERVAL_MS)

    expect(stepOf(app, `thread:${t1}`)?.checked).toBe(true)
    expect(app.catchUp()?.current).toBe(`thread:${t1}`)
    expect(app.catchUpCount()).toBe(count - 1)
  })

  it('a reply added to the review checks the step', async () => {
    const { app, t1 } = await catchingUp()
    await app.startCatchUp(1)

    app.type(t1, 'Part of my review')
    await app.send(t1, 'review')
    await app.settle()

    expect(stepOf(app, `thread:${t1}`)?.checked).toBe(true)
  })

  it('resolving checks the step', async () => {
    const { app, t1 } = await catchingUp()
    await app.startCatchUp(1)
    const count = app.catchUpCount()

    await app.resolve(t1, true)

    expect(stepOf(app, `thread:${t1}`)?.checked).toBe(true)
    expect(app.catchUpCount()).toBe(count - 1)
  })

  it('coming back opens on the first unchecked step', async () => {
    const { app, t1 } = await catchingUp()
    await app.startCatchUp(1)
    await app.resolve(t1, true)

    await app.leaveCatchUp()
    await app.startCatchUp(1)

    expect(app.catchUp()?.current).toBe('file:b.ts')
  })

  it('a restart keeps what’s checked', async () => {
    const { app, t1 } = await catchingUp()
    await app.startCatchUp(1, 'files')
    await app.toggleSeen('b.ts')

    const restarted = await app.restart()
    await restarted.settle()

    expect(restarted.prTab()).toBe('catch_up')
    expect(stepOf(restarted, 'file:b.ts')?.checked).toBe(true)
    expect(restarted.catchUp()?.current).toBe(`thread:${t1}`)
  })

  it('after a restart, it opens on the first unchecked step once git has compared', async () => {
    const { world, t1 } = await reviewedThenReworked()
    const app = await boot(world)
    await app.startCatchUp(1)
    expect(app.catchUp()?.current).toBe(`thread:${t1}`)

    const restarted = await app.restart()
    await restarted.settle()

    expect(restarted.catchUp()?.current).toBe(`thread:${t1}`)
  })

  it('g u while git still compares opens on the first unchecked step once it has', async () => {
    const { world, t1, t9 } = await reviewedThenReworked()
    const app = await boot(world)
    // Something already shows the summary, so opening the PR compares at once.
    ;(await import('~/composables/usePrSummary')).usePrSummary()
    await app.select('waiting')
    await app.openThread(t9)

    await app.shortcut('startCatchUp')

    expect(app.prTab()).toBe('catch_up')
    expect(app.catchUp()?.current).toBe(`thread:${t1}`)
  })

  it('after a restart, answering the step on screen keeps it there', async () => {
    const { app, t1 } = await catchingUp()
    await app.startCatchUp(1)
    const restarted = await app.restart()
    await restarted.settle()
    expect(restarted.catchUp()?.current).toBe(`thread:${t1}`)

    await restarted.resolve(t1, true)

    expect(restarted.catchUp()?.current).toBe(`thread:${t1}`)
  })

  it('leaving finds the pr as it was', async () => {
    const { app, t9 } = await catchingUp()
    // The local branch changes both files, a.ts its own way.
    app.world.git.setBranch(CHECKOUT, 'b1', {
      tip: 'l1',
      mergeBase: 'm1',
      files: [fileChange('a.ts', { blobSha: 'local-a' }), fileChange('b.ts')],
    })
    await app.openFiles(1)
    await app.setFileSource('local')
    const { usePrFiles } = await import('~/composables/usePrFiles')
    // b.ts, which Catch up marks seen, so a pick lost on the way would fall back to a.ts.
    usePrFiles().select('b.ts')
    await app.openThread(t9)

    await app.startCatchUp(1)
    await app.moveInCatchUp({ key: 'file:b.ts' })
    expect(app.fileSource()).toBe('remote')
    await app.toggleSeen('b.ts')
    await app.leaveCatchUp()

    expect(app.prTab()).toBe('conversation')
    expect(app.place()).toEqual({ kind: 'pr', prKey: 'o/r#1', threadKey: t9 })
    await app.openFiles(1)
    expect(app.fileSource()).toBe('local')
    expect(app.selectedFile()).toBe('b.ts')
  })

  it('resolve acts on the step’s thread', async () => {
    const { app, t1, t9 } = await catchingUp()
    await app.openPr(1)
    await app.openThread(t9)
    await app.startCatchUp(1)
    expect(app.catchUp()?.current).toBe(`thread:${t1}`)

    await app.shortcut('resolve')

    expect(app.isResolved(t1)).toBe(true)
    expect(app.isResolved(t9)).toBe(false)
  })

  it('resolving the step that’s also the open thread leaves the pr’s open thread alone', async () => {
    const { app, t1, t9 } = await catchingUp()
    await app.openPr(1)
    expect(app.place().threadKey).toBe(t1)
    const t9Unread = app.isUnread(t9)
    await app.startCatchUp(1)

    await app.shortcut('resolve')

    expect(app.isResolved(t1)).toBe(true)
    expect(app.place().threadKey).toBe(t1)
    expect(app.isUnread(t9)).toBe(t9Unread)
    expect(app.catchUp()?.current).toBe(`thread:${t1}`)
  })

  it('v marks the step’s file', async () => {
    const { app } = await catchingUp()
    await app.openFiles(1)
    const { usePrFiles } = await import('~/composables/usePrFiles')
    usePrFiles().select('a.ts')
    await app.startCatchUp(1, 'files')
    expect(app.catchUp()?.current).toBe('file:b.ts')

    await app.shortcut('toggleSeen')

    expect(stepOf(app, 'file:b.ts')?.checked).toBe(true)
    expect(app.catchUp()?.current).toBe('file:b.ts')
    await app.leaveCatchUp()
    expect(app.prTab()).toBe('files')
    expect(app.selectedFile()).toBe('a.ts')
  })

  it('j and k move between steps, and n to the next unchecked', async () => {
    const { app, t1 } = await catchingUp()
    await app.startCatchUp(1)

    await app.shortcut('nextThread')
    expect(app.catchUp()?.current).toBe('file:b.ts')
    await app.toggleSeen('b.ts')
    await app.shortcut('previousThread')
    expect(app.catchUp()?.current).toBe(`thread:${t1}`)

    await app.shortcut('nextNeedingYou')

    expect(app.catchUp()?.current).toBe('review')
  })

  it('g u starts catch up from a thread in the inbox', async () => {
    const { app, t1 } = await catchingUp()
    await app.select('inbox')
    await app.openThread(t1)

    await app.shortcut('startCatchUp')

    expect(app.place().prKey).toBe('o/r#1')
    expect(app.prTab()).toBe('catch_up')
  })

  it('copying the path copies the step’s file', async () => {
    const { app, world } = await catchingUp()
    await app.startCatchUp(1)
    await app.moveInCatchUp({ key: 'file:b.ts' })

    await app.command('copy path', 1)

    expect(world.copied).toEqual(['b.ts'])
  })

  it('another pr opens on its conversation, not in catch up', async () => {
    const world = createWorld()
    world.github.seed(reviewedPr(2, 'k1', 'k2').seeded)
    await reviewedThenAnswered(world)
    await checkoutWith(world, ['h1', 'h2', 'k1', 'k2'], { h2: [fileChange('b.ts')] })
    const app = await boot(world)
    await app.startCatchUp(1)

    await app.openPr(2)

    expect(app.prTab()).toBe('conversation')
    expect(app.catchUp()).toBeNull()
  })

  it('back returns into catch up as it was left', async () => {
    const world = createWorld()
    world.github.seed(reviewedPr(2, 'k1', 'k2').seeded)
    const { t1 } = await reviewedThenAnswered(world)
    await checkoutWith(world, ['h1', 'h2', 'k1', 'k2'], { h2: [fileChange('b.ts')] })
    const app = await boot(world)
    await app.startCatchUp(1)
    await app.resolve(t1, true)
    await app.moveInCatchUp({ key: 'file:b.ts' })
    await app.openPr(2)

    await app.back()

    expect(app.place().prKey).toBe('o/r#1')
    expect(app.prTab()).toBe('catch_up')
    expect(app.catchUp()?.current).toBe('file:b.ts')
    expect(stepOf(app, `thread:${t1}`)?.checked).toBe(true)
    expect(stepOf(app, 'file:b.ts')?.read).toBe(true)
  })

  it('leaving after going back returns to the tab that pr’s catch up started from', async () => {
    const world = createWorld()
    world.github.seed(reviewedPr(2, 'k1', 'k2').seeded)
    await reviewedThenAnswered(world)
    await checkoutWith(world, ['h1', 'h2', 'k1', 'k2'], { h2: [fileChange('b.ts')] })
    const app = await boot(world)
    await app.openFiles(1)
    await app.startCatchUp(1)
    await app.startCatchUp(2)
    expect(app.place().prKey).toBe('o/r#2')

    while (app.place().prKey !== 'o/r#1') await app.back()
    expect(app.prTab()).toBe('catch_up')
    await app.leaveCatchUp()

    expect(app.prTab()).toBe('files')
  })

  it('a push synced in keeps the current step', async () => {
    const { world, t1, theirs } = await reviewedThenAnswered()
    await checkoutWith(world, ['h1', 'h2', 'h3'], { h2: [fileChange('b.ts')], h3: [fileChange('d.ts')] })
    const app = await boot(world)
    await app.startCatchUp(1, 'files')
    const listed = keys(app)
    expect(listed).toEqual([`thread:${t1}`, 'file:b.ts', 'review'])

    world.github.push(theirs.key, 'h3', [fileChange('a.ts'), fileChange('d.ts')])
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.settle()

    expect(app.catchUp()?.current).toBe('file:b.ts')
    // Only h3 changed d.ts, so its step says the push is in.
    expect(keys(app)).toEqual([...(listed ?? []).slice(0, 2), 'file:d.ts', 'review'])
    expect(app.catchUp()?.steps.filter(step => step.checked)).toEqual([])
  })

  it('all changes lists open comments and every file', async () => {
    const world = createWorld()
    const bot: Actor = { login: 'coderabbitai', kind: 'bot' }
    const mine = pr(1, { author: me })
    const thread = codeThread(mine, 'B1', { path: 'a.ts' })
    const said: ConvEvent = comment(thread.key, mine.key, bot, '2025-12-31T10:00:00Z')
    world.github.seed(snapshot(mine, { threads: [thread], events: [said] }))
    world.github.setFiles(mine.key, [fileChange('a.ts'), fileChange('b.ts')])
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    await app.changeSetting('countedBots', ['coderabbitai'])

    await app.startCatchUp(1)

    expect(keys(app)).toEqual([`thread:${thread.key}`, 'file:a.ts', 'file:b.ts', 'handoff'])
  })

  it('the review step is checked once you review today’s head', async () => {
    const { app, main } = await catchingUp()
    await app.startCatchUp(1)

    await app.setReview(main, 'approve')
    await app.send(main)
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.settle()

    expect(stepOf(app, 'review')?.checked).toBe(true)
  })

  it('r a in catch up starts the review at its last step', async () => {
    const { app, t1, main } = await catchingUp()
    await app.openPr(1)
    expect(app.place().threadKey).toBe(t1)
    await app.startCatchUp(1)

    await app.shortcut('reviewApprove')

    expect(app.prTab()).toBe('catch_up')
    expect(app.catchUp()?.current).toBe('review')
    expect(app.place().threadKey).toBe(t1)
    expect(app.draftReview(main)).toBe('approve')
  })

  it('a review started on a step is submitted at the last step', async () => {
    const { app, world, theirs, t1, main } = await catchingUp()
    await app.startCatchUp(1)
    app.type(t1, 'Part of my review')
    await app.send(t1, 'review')
    expect(app.pendingReviewComments()).toHaveLength(1)

    await app.moveInCatchUp({ key: 'review' })
    await app.setReview(main, 'comment')
    await app.send(main)
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.settle()

    expect(app.pendingReviewComments()).toEqual([])
    const review = `review:${theirs.nodeId}`
    expect(world.github.writes).toContainEqual({
      method: 'replyToThread',
      args: [expect.any(String), 'Part of my review', review],
    })
    const reviews = world.github.writes.filter(write => write.method === 'submitReview')
    expect(reviews).toEqual([{ method: 'submitReview', args: [theirs.nodeId, 'comment', '', review] }])
    expect(app.conversation(t1)).toContainEqual({ author: 'me', body: 'Part of my review', sending: false })
  })

  it('a review waiting from a step shows at the last step until a verdict is picked', async () => {
    const { app, world, theirs, t1, main } = await catchingUp()
    await app.startCatchUp(1)
    app.type(t1, 'Part of my review')
    await app.send(t1, 'review')

    await app.moveInCatchUp({ key: 'review' })

    // Moving picks no verdict: the step says the comment waits, from the pending review.
    expect(app.draftReview(main)).toBeNull()
    expect(app.pendingReviewComments()).toHaveLength(1)

    await app.setReview(main, 'approve')
    await app.send(main)
    await app.passTime(FOCUSED_INTERVAL_MS)
    await app.settle()

    expect(app.pendingReviewComments()).toEqual([])
    expect(world.github.writes.filter(write => write.method === 'submitReview')).toEqual([
      { method: 'submitReview', args: [theirs.nodeId, 'approve', '', `review:${theirs.nodeId}`] },
    ])
    expect(stepOf(app, 'review')?.checked).toBe(true)
  })

  it('a closed pr has no last step', async () => {
    const { app, world, theirs } = await catchingUp()
    world.github.updatePullRequest(theirs.key, { status: 'closed', updatedAt: '2026-01-01T00:00:05Z' })
    await app.passTime(FOCUSED_INTERVAL_MS)
    expect(app.prInfo(1).status).toBe('closed')

    await app.startCatchUp(1)

    expect(keys(app)).toContain('file:b.ts')
    expect(keys(app)).not.toContain('review')
  })
})
