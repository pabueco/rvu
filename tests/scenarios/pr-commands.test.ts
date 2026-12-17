import { createHash } from 'node:crypto'
import type { ConvEvent, PullRequest } from '@core/domain/types'
import { describe, expect, it } from 'vitest'
import { anna, codeThread, comment, fileChange, me, pr, snapshot } from '@core/testing/builders'
import { boot, type App } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

const CHECKOUT = '/src/r'
const PR_URL = 'https://github.com/o/r/pull/1'
const THREAD_URL = `${PR_URL}#discussion_r1`
const GRAPHITE_PR_URL = 'https://app.graphite.com/github/pr/o/r/1'
const STACK_COMMENT = 'Stack [link](x?utm_source=stack-comment)'

/** The viewer's PR 1, with Anna's question in a code thread and the main thread. */
async function worldWithPr(extra: Parameters<typeof pr>[1] = {}) {
  const world = createWorld()
  const pullRequest = pr(1, { title: 'Fix login', url: PR_URL, author: me, ...extra })
  const thread = codeThread(pullRequest, 'T1', { path: 'src/a.ts', lineRange: { start: 3, end: 5 }, url: THREAD_URL })
  const main = codeThread(pullRequest, 'main', {
    key: `${pullRequest.key}:main`,
    kind: 'main',
    remoteId: pullRequest.nodeId,
    path: null,
    lineRange: null,
  })
  world.github.seed(
    snapshot(pullRequest, {
      threads: [thread, main],
      events: [comment(thread.key, pullRequest.key, anna, '2025-12-31T10:00:00Z', 'Why?')],
    }),
  )
  world.github.setFiles(pullRequest.key, [fileChange('src/a.ts'), fileChange('src/b.ts')])
  await addRepoToDb(world, 'o/r')
  return { world, pullRequest, thread, main }
}

/** Graphite's own comment on the PR, which is how a repo shows it uses Graphite. */
const graphiteComment = (prKey: string) => comment(`${prKey}:main`, prKey, anna, '2025-12-31T11:00:00Z', STACK_COMMENT)

describe('opening links', () => {
  it('opening the PR, its thread, its checks or the GitHub page opens the link', async () => {
    const { world, thread } = await worldWithPr()
    const app = await boot(world)
    await app.openThread(thread.key)

    await app.command('open PR', 1)
    await app.command('open thread', 1)
    await app.command('open checks', 1)
    await app.command('open on GitHub', 1)

    expect(world.opened).toEqual([PR_URL, THREAD_URL, `${PR_URL}/checks`, PR_URL])
  })

  it('a repo whose PRs carry Graphite stack comments opens the PR on Graphite', async () => {
    const { world, pullRequest, thread } = await worldWithPr()
    world.github.updatePullRequest(pullRequest.key, {}, [graphiteComment(pullRequest.key)])
    const app = await boot(world)
    await app.openThread(thread.key)

    await app.command('open PR', 1)
    await app.command('open on GitHub', 1)

    expect(app.prHeader().hostName).toBe('Graphite')
    expect(world.opened).toEqual([GRAPHITE_PR_URL, PR_URL])
  })

  it("a file of the Files tab opens at its place in GitHub's diff", async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    await app.openFiles(1)

    await app.command('open file on GitHub', 1)

    // GitHub anchors a file by the SHA-256 of its path.
    const digest = createHash('sha256').update('src/a.ts').digest('hex')
    expect(world.opened).toEqual([`${PR_URL}/files#diff-${digest}`])
  })

  it('opening the PR view from a folder opens the PR with the same thread', async () => {
    const { world, thread } = await worldWithPr()
    const app = await boot(world)
    await app.openThread(thread.key)
    expect(app.place()).toEqual({ kind: 'folder', id: 'inbox', threadKey: thread.key })

    await app.command('open PR view', 1)

    expect(app.place()).toEqual({ kind: 'pr', prKey: 'o/r#1', threadKey: thread.key })
  })
})

describe('copying', () => {
  it.each([
    ['copy branch', 'b1', 'Copied branch name'],
    ['copy PR ID', '1', 'Copied PR ID'],
    ['copy title', 'Fix login', 'Copied title'],
    ['copy PR link', PR_URL, 'Copied link to PR'],
    ['copy GitHub link', PR_URL, 'Copied link to GitHub'],
    ['copy thread link', THREAD_URL, 'Copied link to thread'],
    ['copy checkout', 'gh pr checkout 1', 'Copied checkout command'],
    ['copy local checkout', 'git switch b1', 'Copied local checkout command'],
  ] as const)('%s copies %s and says so', async (command, text, title) => {
    const { world, thread } = await worldWithPr()
    const app = await boot(world)
    await app.openThread(thread.key)

    await app.command(command, 1)

    expect(world.copied).toEqual([text])
    expect(world.toasts).toEqual([{ title, description: text, duration: 2000 }])
  })

  it('c i copies nothing without a PR on screen', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)

    await app.shortcut('copyPrId')

    expect(world.copied).toEqual([])
  })

  it('on Graphite, the checkout commands and the PR link are its own', async () => {
    const { world, pullRequest, thread } = await worldWithPr()
    world.github.updatePullRequest(pullRequest.key, {}, [graphiteComment(pullRequest.key)])
    const app = await boot(world)
    await app.openThread(thread.key)

    await app.command('copy checkout', 1)
    await app.command('copy local checkout', 1)
    await app.command('copy PR link', 1)

    expect(world.copied).toEqual(['gt get b1', 'gt co b1', GRAPHITE_PR_URL])
  })

  it("the open thread's path is copied with its lines, or plain", async () => {
    const { world, thread } = await worldWithPr()
    const app = await boot(world)
    await app.openThread(thread.key)

    await app.command('copy path', 1)
    await app.command('copy plain path', 1)

    expect(world.copied).toEqual(['src/a.ts:3-5', 'src/a.ts'])
  })

  it("on the Files tab, the selected file's path is copied", async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    await app.openFiles(1)

    await app.command('copy path', 1)

    expect(world.copied).toEqual(['src/a.ts'])
  })

  it('a thread with no path copies nothing', async () => {
    const { world, main } = await worldWithPr()
    const app = await boot(world)
    await app.openThread(main.key)

    await app.command('copy path', 1)

    expect(world.copied).toEqual([])
    expect(world.toasts).toEqual([])
  })
})

describe('the editor', () => {
  it('a file of the Files tab opens in the checkout at its first changed line', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openFiles(1)

    expect(app.prHeader().canOpenInEditor).toBe(true)
    await app.command('open in editor', 1)

    expect(world.editorLaunches).toEqual([
      { kind: 'program', program: 'code', args: [CHECKOUT, '-g', `${CHECKOUT}/src/a.ts:1`] },
    ])
  })

  it('the open thread opens at the last line it is about', async () => {
    const { world, thread } = await worldWithPr()
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)
    await app.openThread(thread.key)

    await app.command('open in editor', 1)

    expect(world.editorLaunches).toEqual([
      { kind: 'program', program: 'code', args: [CHECKOUT, '-g', `${CHECKOUT}/src/a.ts:5`] },
    ])
  })

  it('without a checkout, nothing opens', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    await app.openFiles(1)

    expect(app.prHeader().canOpenInEditor).toBe(false)
    await app.command('open in editor', 1)

    expect(world.opened).toEqual([])
    expect(world.toasts).toEqual([])
  })

  it('opening the worktree of a PR that is not checked out says so', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    await app.setCheckout('o/r', CHECKOUT)

    await app.command('open worktree', 1)

    expect(world.opened).toEqual([])
    expect(world.toasts).toEqual([{ title: 'This PR isn’t checked out on this machine.' }])
  })
})

describe('refreshing', () => {
  it('reads the PR now rather than at the next sync', async () => {
    const { world, pullRequest } = await worldWithPr()
    const app = await boot(world)
    await app.openPr(1)
    world.github.updatePullRequest(pullRequest.key, { title: 'Fix login, again', updatedAt: '2025-12-31T13:00:00Z' })

    await app.command('refresh', 1)

    expect(app.prInfo(1).title).toBe('Fix login, again')
    expect(world.toasts).toEqual([])
  })

  it('a failed refresh shows a toast', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    await app.openPr(1)
    world.github.failNext('fetchPulls', new Error('GitHub is down'))

    await app.command('refresh', 1)

    expect(world.toasts).toEqual([{ title: 'GitHub is down', color: 'error' }])
  })
})

describe('the header', () => {
  it('knows whether the viewer owns the PR, can review it or is asked to', async () => {
    const { world } = await worldWithPr({ author: anna, reviewRequests: [{ kind: 'user', login: 'me' }] })
    world.github.seed(snapshot(pr(2, { author: me })))
    const app = await boot(world)

    await app.openPr(1)
    expect(app.prHeader()).toMatchObject({ isMine: false, canReview: true, reviewRequested: true })

    await app.openPr(2)
    expect(app.prHeader()).toMatchObject({ isMine: true, canReview: false, reviewRequested: false })
  })

  it('starting a review opens the main thread written as the verdict, and sends nothing', async () => {
    const { world, main } = await worldWithPr({ author: anna })
    const app = await boot(world)

    await app.startReview(1, 'approve')

    expect(app.place()).toEqual({ kind: 'pr', prKey: 'o/r#1', threadKey: main.key })
    expect(app.draftReview(main.key)).toBe('approve')
    expect(world.github.writes).toEqual([])
  })

  it('starting a review without a verdict keeps one already picked, otherwise it is a comment', async () => {
    const { world, main } = await worldWithPr({ author: anna })
    const app = await boot(world)

    await app.startReview(1)
    expect(app.draftReview(main.key)).toBe('comment')

    await app.setReview(main.key, 'request_changes')
    await app.startReview(1)
    expect(app.draftReview(main.key)).toBe('request_changes')
  })

  it("the viewer's own PR can't be reviewed", async () => {
    const { world, main } = await worldWithPr()
    const app = await boot(world)

    await app.startReview(1, 'approve')

    expect(app.draftStatus(main.key)).toBeNull()
  })
})

describe('the pending review', () => {
  async function worldWithPendingReview() {
    const { world, pullRequest, thread, main } = await worldWithPr()
    const own = codeThread(pullRequest, 'own', {
      path: 'src/b.ts',
      can: { reply: false, resolve: false, unresolve: false },
    })
    const pending = (id: string, threadKey: string) => ({
      ...comment(threadKey, pullRequest.key, me, '2026-01-02T00:00:00Z', 'Rename'),
      id,
      pending: true,
    })
    world.github.seed(
      snapshot(pullRequest, {
        threads: [thread, main, own],
        events: [
          comment(thread.key, pullRequest.key, anna, '2026-01-01T00:00:00Z'),
          pending('pc1', thread.key),
          pending('pc2', own.key),
        ],
        pendingReview: { id: 'rv1' },
      }),
    )
    return { world, thread, own }
  }

  it('a pending comment opens its thread, also one that so far exists only in the review', async () => {
    const { world, thread, own } = await worldWithPendingReview()
    const app = await boot(world)

    await app.openPendingComment(1, 'pc1')
    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1', threadKey: thread.key })

    await app.openPendingComment(1, 'pc2')
    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#1', threadKey: own.key })
    expect(world.opened).toEqual([])
  })

  async function discard(app: App) {
    await app.command('discard pending review', 1)
    await app.answerConfirm(true)
  }

  it('discarding it asks first, and does nothing on a no', async () => {
    const { world } = await worldWithPendingReview()
    const app = await boot(world)

    await app.command('discard pending review', 1)
    expect(app.confirmQuestion()).toEqual({
      title: 'Discard your pending review?',
      description: 'Its 2 comments are deleted from GitHub. This can’t be undone.',
      details: [],
    })
    await app.answerConfirm(false)

    expect(app.confirmQuestion()).toBeNull()
    expect(world.github.writes).toEqual([])
    expect(app.pendingReviewComments()).toEqual(['pc1', 'pc2'])
  })

  it('discarding it deletes it on GitHub', async () => {
    const { world } = await worldWithPendingReview()
    const app = await boot(world)

    await discard(app)

    expect(world.github.writes).toEqual([{ method: 'deletePendingReview', args: ['rv1'] }])
    expect(world.toasts).toEqual([])
  })

  it('discarding it takes the review away at once', async () => {
    const { world } = await worldWithPendingReview()
    const app = await boot(world)
    await app.openPr(1)
    const release = world.github.holdNext('deletePendingReview')

    await discard(app)
    expect(app.pendingReviewComments()).toEqual([])

    release()
    await app.settle()
    expect(app.pendingReviewComments()).toEqual([])
  })

  it('discarding a review GitHub is still starting deletes the one it started', async () => {
    const { world, pullRequest, thread } = await worldWithPr()
    const app = await boot(world)
    await app.openPr(1)
    const release = world.github.holdNext('startPendingReview')
    app.type(thread.key, 'Part of my review')
    await app.send(thread.key, 'review')

    await discard(app)
    release()
    await app.settle()

    expect(app.pendingReviewComments()).toEqual([])
    expect(world.github.writes.at(-1)).toEqual({
      method: 'deletePendingReview',
      args: [`review:${pullRequest.nodeId}`],
    })
    expect(world.toasts).toEqual([])
  })

  it('a failed discard brings the review back and shows a toast', async () => {
    const { world } = await worldWithPendingReview()
    const app = await boot(world)
    world.github.failNext('deletePendingReview', new Error('GitHub is down'))

    await discard(app)

    expect(world.github.writes).toEqual([])
    expect(app.pendingReviewComments()).toEqual(['pc1', 'pc2'])
    expect(world.toasts).toMatchObject([{ title: 'Couldn’t discard the review: GitHub is down', color: 'error' }])
  })
})

describe('renaming a PR', () => {
  it('saving a new title tells GitHub and shows it at once', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)

    await app.setTitle(1, 'Fix the login')

    expect(world.github.writes).toEqual([{ method: 'setPrTitle', args: ['n1', 'Fix the login'] }])
    expect(app.prInfo(1).title).toBe('Fix the login')
  })

  it('a new title shows at once, and a failed one comes back with Retry', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    const release = world.github.holdNext('setPrTitle')

    await app.setTitle(1, 'Fix the login')
    expect(app.prInfo(1).title).toBe('Fix the login')

    release()
    await app.settle()
    expect(app.prInfo(1).title).toBe('Fix the login')
  })

  it('a failed rename names the PR and offers to try again', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    world.github.failNext('setPrTitle', new Error('GitHub is down'))

    await app.setTitle(1, 'Fix the login')

    // It stays until it's used, as after leaving the PR, Retry is the way back to what was typed.
    expect(world.toasts).toMatchObject([
      { title: 'Couldn’t save the title of o/r #1: GitHub is down', color: 'error', duration: 0 },
    ])
    expect(app.prInfo(1).title).toBe('Fix login')

    await app.chooseOnToast('Retry')
    expect(app.prInfo(1).title).toBe('Fix the login')
  })
})

describe('starting a description edit', () => {
  const descriptionOf = (pullRequest: PullRequest): ConvEvent => ({
    ...comment(`${pullRequest.key}:main`, pullRequest.key, me, '2025-12-31T09:00:00Z', 'About'),
    id: `${pullRequest.key}:description`,
    kind: 'description',
    remote: { kind: 'pull', id: pullRequest.nodeId, can: { edit: true, delete: false, react: false } },
  })

  async function worldWithDescription() {
    const setup = await worldWithPr()
    setup.world.github.updatePullRequest(setup.pullRequest.key, {}, [descriptionOf(setup.pullRequest)])
    return setup
  }

  it('from a smart folder, opens the description in PR view', async () => {
    const { world, thread } = await worldWithDescription()
    const app = await boot(world)
    await app.openThread(thread.key)

    await app.command('edit description', 1)

    expect(app.place()).toEqual({ kind: 'pr', prKey: 'o/r#1', threadKey: 'o/r#1:description' })
    expect(app.descriptionEditRequest()).toBe('o/r#1')
  })

  it('without a description, opens the main conversation', async () => {
    const { world, thread } = await worldWithPr()
    const app = await boot(world)
    await app.openThread(thread.key)

    await app.command('edit description', 1)

    expect(app.place().threadKey).toBe('o/r#1:main')
    expect(app.descriptionEditRequest()).toBe('o/r#1')
  })

  it('from the Files tab, goes back to the conversation', async () => {
    const { world } = await worldWithDescription()
    const app = await boot(world)
    await app.openFiles(1)

    await app.command('edit description', 1)

    expect(app.prTab()).toBe('conversation')
    expect(app.place().threadKey).toBe('o/r#1:description')
  })

  it('opens it on a closed PR too, whose page shows its threads', async () => {
    const { world } = await worldWithDescription()
    const app = await boot(world)
    await app.openFiles(1)
    await app.setPrState(1, 'closed')

    await app.command('edit description', 1)

    expect(app.prTab()).toBe('conversation')
    expect(app.place().threadKey).toBe('o/r#1:description')
    expect(app.descriptionEditRequest()).toBe('o/r#1')
  })
})

describe('changing the state of one PR', () => {
  it('closing an open PR tells GitHub and shows it closed', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)

    await app.setPrState(1, 'closed')

    expect(world.github.writes).toEqual([{ method: 'changePrState', args: ['n1', 'close'] }])
    expect(app.prInfo(1)).toMatchObject({ status: 'closed', isDraft: false })
  })

  it('closing shows at once', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    const release = world.github.holdNext('changePrState')

    await app.setPrState(1, 'closed')
    expect(app.prInfo(1).status).toBe('closed')

    release()
    await app.settle()
    expect(app.prInfo(1).status).toBe('closed')
  })

  it('reopening a closed PR as a draft takes both steps, reopening first', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    await app.setPrState(1, 'closed')

    await app.setPrState(1, 'draft')

    expect(world.github.writes).toEqual([
      { method: 'changePrState', args: ['n1', 'close'] },
      { method: 'changePrState', args: ['n1', 'reopen'] },
      { method: 'changePrState', args: ['n1', 'draft'] },
    ])
    expect(app.prInfo(1)).toMatchObject({ status: 'open', isDraft: true })
  })

  it('a PR already in that state is left alone', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)

    await app.setPrState(1, 'open')

    expect(world.github.writes).toEqual([])
    expect(world.toasts).toEqual([])
  })

  it('a failed change shows a toast and leaves the PR as it was', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    world.github.failNext('changePrState', new Error('GitHub is down'))

    await app.setPrState(1, 'closed')

    expect(world.toasts).toMatchObject([{ title: 'Couldn’t change the PR’s state: GitHub is down', color: 'error' }])
    expect(world.github.writes).toEqual([])
    expect(app.prInfo(1).status).toBe('open')
  })
})

describe('choosing the reviewers of one PR', () => {
  const asked = (...logins: string[]) => logins.map(login => ({ kind: 'user' as const, login }))

  it('asks the newly chosen and takes back those no longer chosen, whatever their case', async () => {
    const { world } = await worldWithPr({ reviewRequests: asked('Bob', 'dave') })
    const app = await boot(world)

    await app.setReviewers(1, ['bob', 'carol'])

    expect(world.github.writes).toEqual([
      { method: 'requestReviewers', args: ['o/r', 1, ['carol']] },
      { method: 'removeReviewRequests', args: ['o/r', 1, ['dave']] },
    ])
    expect(app.prInfo(1).reviewRequests).toEqual(['Bob', 'carol'])
    expect(world.toasts).toEqual([{ title: 'Asked @carol for review', description: 'Stopped asking @dave.' }])
  })

  it('keeps the case of the logins it sends and shows', async () => {
    const { world } = await worldWithPr({ reviewRequests: asked('Bob') })
    const app = await boot(world)

    await app.setReviewers(1, ['Carol'])

    expect(world.github.writes).toEqual([
      { method: 'requestReviewers', args: ['o/r', 1, ['Carol']] },
      { method: 'removeReviewRequests', args: ['o/r', 1, ['Bob']] },
    ])
    expect(app.prInfo(1).reviewRequests).toEqual(['Carol'])
    expect(world.toasts).toEqual([{ title: 'Asked @Carol for review', description: 'Stopped asking @Bob.' }])
  })

  it('asking a reviewer shows at once, and says so once it went through', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)
    const release = world.github.holdNext('requestReviewers')

    await app.setReviewers(1, ['anna'])
    expect(app.prInfo(1).reviewRequests).toContain('anna')
    expect(world.toasts).toEqual([])

    release()
    await app.settle()
    expect(app.prInfo(1).reviewRequests).toContain('anna')
    expect(world.toasts).toEqual([{ title: 'Asked @anna for review' }])
  })

  it('says who was asked', async () => {
    const { world } = await worldWithPr()
    const app = await boot(world)

    await app.setReviewers(1, ['bob', 'carol'])

    expect(world.toasts).toEqual([{ title: 'Asked @bob and @carol for review' }])
  })

  it('leaves a requested team as it is', async () => {
    const { world } = await worldWithPr({ reviewRequests: [{ kind: 'team', slug: 'o/core' }, ...asked('bob')] })
    const app = await boot(world)

    await app.setReviewers(1, [])

    expect(world.github.writes).toEqual([{ method: 'removeReviewRequests', args: ['o/r', 1, ['bob']] }])
    expect(app.prInfo(1).reviewRequests).toEqual(['o/core'])
    expect(world.toasts).toEqual([{ title: 'Stopped asking @bob for review' }])
  })

  it('choosing the same people sends nothing', async () => {
    const { world } = await worldWithPr({ reviewRequests: asked('bob') })
    const app = await boot(world)

    await app.setReviewers(1, ['bob'])

    expect(world.github.writes).toEqual([])
    expect(world.toasts).toEqual([])
  })

  it('a failed request shows a toast and does not go on to take requests back', async () => {
    const { world } = await worldWithPr({ reviewRequests: asked('dave') })
    const app = await boot(world)
    world.github.failNext('requestReviewers', new Error('GitHub is down'))

    await app.setReviewers(1, ['carol'])

    expect(world.toasts).toMatchObject([{ title: 'Couldn’t change the reviewers: GitHub is down', color: 'error' }])
    expect(world.github.writes).toEqual([])
    expect(app.prInfo(1).reviewRequests).toEqual(['dave'])
  })
})

const BUG = { id: 'L1', name: 'bug', color: 'd73a4a' }
const DOCS = { id: 'L2', name: 'docs', color: '0075ca' }
const FRONTEND = { id: 'L3', name: 'frontend', color: '1d76db' }
const REPO_LABELS = [BUG, DOCS, FRONTEND].map(label => ({ ...label, description: null }))

describe('choosing the labels of one PR', () => {
  async function worldWithLabels(...labels: PullRequest['labels']) {
    const { world } = await worldWithPr({ labels })
    world.github.seedLabels('o/r', REPO_LABELS)
    return world
  }

  it('adds the newly ticked and removes the unticked, by id', async () => {
    const world = await worldWithLabels(BUG, DOCS)
    const app = await boot(world)

    await app.setLabels(1, ['L1', 'L2'], ['L2', 'L3'])

    expect(world.github.writes).toEqual([
      { method: 'addLabels', args: ['n1', ['L3']] },
      { method: 'removeLabels', args: ['n1', ['L1']] },
    ])
    expect(app.prInfo(1).labels).toEqual(['docs', 'frontend'])
    expect(world.toasts).toEqual([])
  })

  it('labels show at once', async () => {
    const world = await worldWithLabels(BUG)
    const app = await boot(world)
    await app.loadRepoLabels('o/r')
    const release = world.github.holdNext('addLabels')

    await app.setLabels(1, ['L1'], ['L1', 'L3'])
    expect(app.prInfo(1).labels).toContain('frontend')

    release()
    await app.settle()
    expect(app.prInfo(1).labels).toEqual(['bug', 'frontend'])
  })

  it('leaves a label added since the picker opened alone', async () => {
    // Docs was added on GitHub after the picker opened with only bug.
    const world = await worldWithLabels(BUG, DOCS)
    const app = await boot(world)

    await app.setLabels(1, ['L1'], ['L1', 'L3'])

    expect(world.github.writes).toEqual([{ method: 'addLabels', args: ['n1', ['L3']] }])
    expect(app.prInfo(1).labels).toEqual(['bug', 'docs', 'frontend'])
  })

  it('changes the PR the picker opened on, even when another PR is on screen by the time it closes', async () => {
    const world = await worldWithLabels(BUG)
    world.github.seed(snapshot(pr(2, { author: me })))
    const app = await boot(world)

    await app.setLabelsAfterSwitching(1, 2, ['L1'], ['L1', 'L3'])

    expect(world.github.writes).toEqual([{ method: 'addLabels', args: ['n1', ['L3']] }])
    expect(app.prInfo(2).labels).toEqual([])
  })

  it('the same picks send nothing', async () => {
    const world = await worldWithLabels(BUG)
    const app = await boot(world)

    await app.setLabels(1, ['L1'], ['L1'])

    expect(world.github.writes).toEqual([])
  })

  it('a failed change shows a toast and reads the PR again', async () => {
    const world = await worldWithLabels()
    const app = await boot(world)
    world.github.failNext('addLabels', new Error('Could not resolve to a node'))
    const readsBefore = world.github.calls('fetchPulls')

    await app.setLabels(1, [], ['L3'])

    expect(world.toasts).toMatchObject([
      { title: 'Couldn’t change the labels: Could not resolve to a node', color: 'error' },
    ])
    expect(world.github.calls('fetchPulls')).toBe(readsBefore + 1)
  })
})

describe("a repo's labels", () => {
  it('fetches at most once a minute, and shows the stored copy after a restart even when GitHub fails', async () => {
    const { world } = await worldWithPr()
    world.github.seedLabels(
      'o/r',
      [BUG, DOCS].map(label => ({ ...label, description: null })),
    )
    const app = await boot(world)

    await app.loadRepoLabels('o/r')
    await app.loadRepoLabels('o/r')
    expect(world.github.calls('repoLabels')).toBe(1)
    expect(app.repoLabels('o/r')).toEqual(['bug', 'docs'])

    await app.passTime(61_000)
    await app.loadRepoLabels('o/r')
    expect(world.github.calls('repoLabels')).toBe(2)

    const restarted = await app.restart()
    await restarted.passTime(61_000)
    world.github.failNext('repoLabels', new Error('offline'))
    await restarted.loadRepoLabels('o/r')
    expect(world.github.calls('repoLabels')).toBe(3)
    expect(restarted.repoLabels('o/r')).toEqual(['bug', 'docs'])
    expect(world.toasts).toEqual([])
  })
})

describe('bulk changes', () => {
  /** The viewer's PRs 1 and 2 (drafts) and 3 (ready), and Anna's draft 4 asking the viewer. */
  async function worldWithPrs() {
    const world = createWorld()
    const mine = (number: number, extra: Parameters<typeof pr>[1] = {}) =>
      pr(number, { author: me, title: `Mine ${number}`, isDraft: true, ...extra })
    world.github.seed(
      snapshot(mine(1, { reviewRequests: [{ kind: 'user', login: 'bob' }], labels: [BUG] })),
      snapshot(mine(2)),
      snapshot(mine(3, { isDraft: false })),
      snapshot(pr(4, { author: anna, isDraft: true, reviewRequests: [{ kind: 'user', login: 'me' }] })),
    )
    world.github.seedLabels('o/r', REPO_LABELS)
    await addRepoToDb(world, 'o/r')
    return world
  }
  /** The order the Overview lists PRs in isn't what's pinned here. */
  const byPr = (writes: { method: string; args: unknown[] }[]) =>
    [...writes].sort((a, b) => JSON.stringify(a.args).localeCompare(JSON.stringify(b.args)))

  it('selecting PRs on the Overview picks exactly those', async () => {
    const app = await boot(await worldWithPrs())

    await app.bulkSelect([1, 2])
    expect(app.bulkSelected().sort()).toEqual([1, 2])

    await app.bulkSelect([3])
    expect(app.bulkSelected()).toEqual([3])
  })

  it('selecting PRs and changing their state writes each and refreshes them', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.bulkSelect([1, 2])

    await app.bulkChangeState('ready')

    expect(byPr(world.github.writes)).toEqual([
      { method: 'changePrState', args: ['n1', 'ready'] },
      { method: 'changePrState', args: ['n2', 'ready'] },
    ])
    expect(app.prInfo(1).isDraft).toBe(false)
    expect(app.prInfo(2).isDraft).toBe(false)
    expect(world.toasts).toEqual([{ title: 'Marked 2 PRs ready for review' }])
  })

  it("PRs that aren't the viewer's are left out and counted", async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.bulkSelect([1, 4])

    await app.bulkChangeState('ready')

    expect(world.github.writes).toEqual([{ method: 'changePrState', args: ['n1', 'ready'] }])
    expect(app.prInfo(4).isDraft).toBe(true)
    expect(world.toasts).toEqual([
      { title: 'Marked 1 PR ready for review', description: 'Left out 1 PR that aren’t yours.' },
    ])
  })

  it('PRs already in that state say there is nothing to change', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.bulkSelect([3])

    await app.bulkChangeState('ready')

    expect(world.github.writes).toEqual([])
    expect(world.toasts).toEqual([{ title: 'Nothing to change' }])
  })

  it('converting to drafts writes the draft change', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.bulkSelect([3])

    await app.bulkChangeState('draft')

    expect(world.github.writes).toEqual([{ method: 'changePrState', args: ['n3', 'draft'] }])
    expect(app.prInfo(3).isDraft).toBe(true)
    expect(world.toasts).toEqual([{ title: 'Converted 1 PR to drafts' }])
  })

  it('bulk requesting reviewers asks only those not already asked, and never the author', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.bulkSelect([1, 2, 4])

    await app.bulkChangeReviewers(['bob', 'anna'], [])

    expect(byPr(world.github.writes)).toEqual([
      { method: 'requestReviewers', args: ['o/r', 1, ['anna']] },
      { method: 'requestReviewers', args: ['o/r', 2, ['bob', 'anna']] },
      { method: 'requestReviewers', args: ['o/r', 4, ['bob']] },
    ])
    expect(app.prInfo(1).reviewRequests).toEqual(['bob', 'anna'])
    expect(world.toasts).toEqual([{ title: 'Changed reviewers on 3 PRs' }])
  })

  it('bulk taking back reviewers removes only open requests', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.bulkSelect([1, 2])

    await app.bulkChangeReviewers([], ['bob'])

    expect(world.github.writes).toEqual([{ method: 'removeReviewRequests', args: ['o/r', 1, ['bob']] }])
    expect(app.prInfo(1).reviewRequests).toEqual([])
    expect(world.toasts).toEqual([{ title: 'Changed reviewers on 1 PR' }])
  })

  it('asking nobody does nothing, and everyone already asked says nothing to change', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.bulkSelect([1])

    await app.bulkChangeReviewers([], [])
    await app.bulkChangeReviewers(['bob'], [])

    expect(world.github.writes).toEqual([])
    expect(world.toasts).toEqual([{ title: 'Nothing to change' }])
  })

  it('bulk adding labels adds only what each PR lacks', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.bulkSelect([1, 2])

    await app.bulkChangeLabels(['L1', 'L2'], [])

    expect(byPr(world.github.writes)).toEqual([
      { method: 'addLabels', args: ['n1', ['L2']] },
      { method: 'addLabels', args: ['n2', ['L1', 'L2']] },
    ])
    expect(app.prInfo(2).labels).toEqual(['bug', 'docs'])
    expect(world.toasts).toEqual([{ title: 'Changed labels on 2 PRs' }])
  })

  it('bulk removing labels takes them off only the PRs that have them', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.bulkSelect([1, 2])

    await app.bulkChangeLabels([], ['L1'])

    expect(world.github.writes).toEqual([{ method: 'removeLabels', args: ['n1', ['L1']] }])
    expect(app.prInfo(1).labels).toEqual([])
    expect(world.toasts).toEqual([{ title: 'Changed labels on 1 PR' }])
  })

  it('a bulk label change adds and removes in one go per PR', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.loadRepoLabels('o/r')
    await app.bulkSelect([1, 2])

    await app.bulkChangeLabels(['L2'], ['L1'])

    expect(byPr(world.github.writes)).toEqual([
      { method: 'removeLabels', args: ['n1', ['L1']] },
      { method: 'addLabels', args: ['n1', ['L2']] },
      { method: 'addLabels', args: ['n2', ['L2']] },
    ])
    expect(app.prInfo(1).labels).toEqual(['docs'])
    expect(app.prInfo(2).labels).toEqual(['docs'])
    expect(world.toasts).toEqual([{ title: 'Changed labels on 2 PRs' }])
  })

  it('adding none does nothing, and labels every PR already has say nothing to change', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.bulkSelect([1])

    await app.bulkChangeLabels([], [])
    await app.bulkChangeLabels(['L1'], [])

    expect(world.github.writes).toEqual([])
    expect(world.toasts).toEqual([{ title: 'Nothing to change' }])
  })

  it('bulk changes show at once and report once', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.loadRepoLabels('o/r')
    await app.bulkSelect([1, 2, 3])
    const release = world.github.holdNext('addLabels')
    world.github.failNext('addLabels', new Error('GitHub is down'))

    await app.bulkChangeLabels(['L2'], [])
    expect([1, 2, 3].map(n => app.prInfo(n).labels.includes('docs'))).toEqual([true, true, true])
    expect(world.toasts).toEqual([])

    release()
    await app.settle()
    expect([1, 2, 3].filter(n => app.prInfo(n).labels.includes('docs'))).toHaveLength(2)
    expect(world.toasts).toMatchObject([{ title: '1 of 3 PRs couldn’t be changed', color: 'error' }])
  })

  it('a failure on one PR in a bulk change reports it and still does the rest', async () => {
    const world = await worldWithPrs()
    const app = await boot(world)
    await app.bulkSelect([1, 2])
    world.github.failNext('changePrState', new Error('GitHub is down'))

    await app.bulkChangeState('ready')

    const [done] = world.github.writes
    const doneNumber = done?.args[0] === 'n1' ? 1 : 2
    const failedNumber = 3 - doneNumber
    expect(world.github.writes).toHaveLength(1)
    expect(app.prInfo(doneNumber).isDraft).toBe(false)
    expect(app.prInfo(failedNumber).isDraft).toBe(true)
    expect(world.toasts).toEqual([
      { title: '1 of 2 PRs couldn’t be changed', description: `#${failedNumber}: GitHub is down`, color: 'error' },
    ])
  })
})

describe('reacting to and deleting a message', () => {
  /** Anna's question, and the viewer's own reply under it, which can be reacted to and deleted. */
  async function worldWithReply() {
    const setup = await worldWithPr()
    const reply: ConvEvent = {
      ...comment(setup.thread.key, setup.pullRequest.key, me, '2025-12-31T10:05:00Z', 'Because'),
      id: 'reply',
      remote: { kind: 'review_comment', id: 'rc1', can: { edit: true, delete: true, react: true } },
    }
    setup.world.github.updatePullRequest(setup.pullRequest.key, {}, [reply])
    return { ...setup, reply }
  }

  it('a reaction shows at once', async () => {
    const { world, thread, reply } = await worldWithReply()
    const app = await boot(world)
    const release = world.github.holdNext('setReaction')

    await app.react(thread.key, reply.id, 'HEART')
    expect(app.reactions(thread.key, reply.id)).toEqual([{ content: 'HEART', count: 1, mine: true }])

    release()
    await app.settle()
    expect(app.reactions(thread.key, reply.id)).toEqual([{ content: 'HEART', count: 1, mine: true }])
    expect(world.github.writes).toEqual([{ method: 'setReaction', args: ['rc1', 'HEART', true] }])
  })

  it('a refused reaction goes away and says so', async () => {
    const { world, thread, reply } = await worldWithReply()
    const app = await boot(world)
    world.github.failNext('setReaction', new Error('GitHub is down'))

    await app.react(thread.key, reply.id, 'HEART')

    expect(app.reactions(thread.key, reply.id)).toEqual([])
    expect(world.toasts).toMatchObject([{ title: 'Couldn’t react: GitHub is down', color: 'error' }])
  })

  it('a deleted message goes at once', async () => {
    const { world, thread, reply } = await worldWithReply()
    const app = await boot(world)
    const release = world.github.holdNext('deleteMessage')

    await app.deleteMessage(thread.key, reply.id)
    expect(app.threadMessages(thread.key)).not.toContain(reply.id)

    release()
    await app.settle()
    expect(app.threadMessages(thread.key)).not.toContain(reply.id)
  })

  it('a deleted message comes back if GitHub refuses', async () => {
    const { world, thread, reply } = await worldWithReply()
    const app = await boot(world)
    world.github.failNext('deleteMessage', new Error('GitHub is down'))

    await app.deleteMessage(thread.key, reply.id)

    expect(app.threadMessages(thread.key)).toContain(reply.id)
    expect(world.toasts).toMatchObject([{ title: 'Couldn’t delete the comment: GitHub is down', color: 'error' }])
  })
})
