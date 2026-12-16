import type { CommandAction, PromptAction } from '@core/actions/action'
import { startRun, type ActionRun, type NewRun } from '@core/actions/run'
import type { Finding, ReviewPoint } from '@core/agents/findings'
import type { Region } from '@core/agents/regions'
import { newItem, newReport, type Item, type Report } from '@core/agents/reports'
import { newReview, type Review } from '@core/agents/review'
import { newDraft, type Draft } from '@core/drafts/drafts'
import type { FileChange } from '@core/domain/prFiles'
import type { Actor, ConvEvent, PullRequest, PullSnapshot, ThreadRecord, Viewer } from '@core/domain/types'
import { buildStackViews, type StackView } from '@core/views/stacks'

export const me: Actor = { login: 'me', kind: 'user' }
export const anna: Actor = { login: 'anna', kind: 'user' }

export function pr(number: number, extra: Partial<PullRequest> = {}): PullRequest {
  return {
    key: `o/r#${number}`,
    nodeId: `n${number}`,
    repo: 'o/r',
    number,
    title: '',
    url: '',
    author: anna,
    isDraft: false,
    isCrossRepository: false,
    baseRef: 'main',
    baseOid: 'base',
    headRef: `b${number}`,
    headOid: `h${number}`,
    createdAt: '2025-12-30T00:00:00Z',
    updatedAt: '2025-12-31T12:00:00Z',
    assignees: [],
    labels: [],
    reviewRequests: [],
    status: 'open',
    merged: false,
    stats: null,
    signals: null,
    ...extra,
  }
}

export function snapshot(pullRequest: PullRequest, extra: Partial<PullSnapshot> = {}): PullSnapshot {
  return {
    pr: pullRequest,
    threads: [],
    events: [],
    detailUpdatedAt: pullRequest.updatedAt,
    pushActivity: [],
    pushActivityHead: null,
    ...extra,
  }
}

export function codeThread(pullRequest: PullRequest, id: string, extra: Partial<ThreadRecord> = {}): ThreadRecord {
  return {
    key: `${pullRequest.key}:t:${id}`,
    prKey: pullRequest.key,
    kind: 'code',
    remoteId: id,
    isResolved: false,
    isOutdated: false,
    path: 'a.ts',
    lineRange: { start: 1, end: 1 },
    diffHunk: null,
    can: { reply: true, resolve: true, unresolve: false },
    url: '',
    ...extra,
  }
}

let commentCount = 0

export function comment(threadKey: string, prKey: string, actor: Actor, at: string, body = 'A comment'): ConvEvent {
  return { id: `c:${threadKey}:${commentCount++}`, kind: 'comment', prKey, threadKey, at, actor, body }
}

/** A modified file whose content is the blob `blob:<path>`. */
export function fileChange(path: string, extra: Partial<FileChange> = {}): FileChange {
  return {
    path,
    previousPath: null,
    status: 'modified',
    additions: 1,
    deletions: 1,
    blobSha: `blob:${path}`,
    patch: '@@ -1 +1 @@\n-old\n+new',
    ...extra,
  }
}

/** A held draft written at the pinned start of time. */
export function draft(threadKey: string, prKey: string, extra: Partial<Draft> = {}): Draft {
  return { ...newDraft(threadKey, prKey, '2026-01-01T00:00:00Z'), ...extra }
}

/** "Test", a command in the background, for every repo. */
export function commandAction(extra: Partial<CommandAction> = {}): CommandAction {
  return {
    id: 'test',
    name: 'Test',
    does: 'command',
    command: 'pnpm test',
    mode: 'background',
    checksOutPr: false,
    repos: null,
    ...extra,
  }
}

/** "Address comments", a prompt in a terminal that takes items, for the default agent and every repo. */
export function promptAction(extra: Partial<PromptAction> = {}): PromptAction {
  return {
    id: 'address',
    name: 'Address comments',
    does: 'prompt',
    prompt: 'Address the comments',
    takesItems: true,
    agentId: null,
    mode: 'terminal',
    checksOutPr: false,
    repos: null,
    ...extra,
  }
}

/** What a run starts from: a command in the background, as no agent or input. */
export function newRun(extra: Partial<NewRun> = {}): NewRun {
  return {
    actionId: 'a1',
    actionName: 'Test',
    command: 'pnpm test',
    mode: 'background',
    prKey: 'o/r#1',
    prTitle: '',
    folder: '/src/r',
    agent: null,
    note: '',
    items: [],
    code: null,
    ...extra,
  }
}

/** A run that succeeded and was read, as one the app stored in an earlier session. */
export function finishedRun(id: string, startedAt: string, extra: Partial<ActionRun> = {}): ActionRun {
  return {
    ...startRun(newRun(), id, startedAt),
    end: { status: 'succeeded', at: startedAt },
    readAt: startedAt,
    ...extra,
  }
}

/** A PR in a stack of `o/r`, on branch `head` into `base`, by anna. */
export function stackSnapshot(
  number: number,
  head: string,
  base: string,
  extra: Partial<PullRequest> = {},
): PullSnapshot {
  return snapshot(
    pr(number, {
      title: `feat(app): change ${number}`,
      baseRef: base,
      headRef: head,
      headOid: 'x',
      createdAt: '',
      updatedAt: String(number),
      ...extra,
    }),
    { detailUpdatedAt: 't' },
  )
}

const stackViewer: Viewer = { login: 'me', teams: [] }

/** The one stack the snapshots make, as `me` sees it. */
export function onlyStack(snapshots: PullSnapshot[]): StackView {
  const stacks = buildStackViews({ repo: 'o/r', snapshots, viewer: stackViewer })
  if (stacks.length !== 1) throw new Error(`Expected one stack, got ${stacks.length}`)
  return stacks[0]!
}

/** Lines 20–21 of `server/export.ts` at the head `h1`, changed in the PR. */
export function region(extra: Partial<Region> = {}): Region {
  return {
    path: 'server/export.ts',
    at: 'head',
    start: 20,
    end: 21,
    firstLine: 'x',
    role: 'the change',
    commit: 'h1',
    changed: true,
    ...extra,
  }
}

/** Review `r1` of `o/r#1`, of type Thorough, running since 10:00, read at `b1..h1`. */
export function review(extra: Partial<Review> = {}): Review {
  return {
    ...newReview({
      id: 'r1',
      prKey: 'o/r#1',
      typeId: 't',
      typeName: 'Thorough',
      scope: 'findings',
      agentId: 'a',
      runId: 'run-r1',
      sessionId: 's',
      worktree: '/w',
      own: false,
      base: 'b1',
      head: 'h1',
      startedAt: '2026-12-12T10:00:00Z',
    }),
    ...extra,
  }
}

/** Review `r1`, of type Thorough, read at `b1..h1`. */
export function reviewPoint(extra: Partial<ReviewPoint> = {}): ReviewPoint {
  return {
    reviewId: 'r1',
    typeName: 'Thorough',
    base: 'b1',
    head: 'h1',
    own: false,
    at: '2026-12-12T10:00:00Z',
    ...extra,
  }
}

/** Finding `f1` of `o/r#1`, to check, on `region()`. */
export function finding(extra: Partial<Finding> = {}): Finding {
  return {
    prKey: 'o/r#1',
    key: 'f1',
    order: 1,
    kind: 'Regression',
    severity: 'medium',
    title: 'Drops rows',
    before: 'kept',
    now: 'dropped',
    regions: [region()],
    howToCheck: 'run it',
    unconfirmed: '',
    threadKey: null,
    found: reviewPoint(),
    decision: null,
    addressed: null,
    ...extra,
  }
}

/** Report `r1` of `o/r#1`, by run `run-1` in Claude Code's session `s1`, read at `b1..h1`, with nothing seen of it yet. */
export function report(extra: Partial<Report> = {}): Report {
  return {
    ...newReport(
      { title: 'Review', introduction: 'Exports stream now.', references: [] },
      {
        prKey: 'o/r#1',
        key: 'r1',
        code: { base: 'b1', head: 'h1', snapshot: false },
        runId: 'run-1',
        actionName: 'Review',
        agent: { id: 'a', name: 'Claude Code', sessionId: 's1' },
        folder: '/w',
        at: '2026-12-12T10:00:00Z',
      },
    ),
    ...extra,
  }
}

/** Item `i1` of `report()`, which needs the user and has no answer, on line 20 of `server/export.ts`. */
export function item(extra: Partial<Item> = {}): Item {
  return {
    ...newItem(
      {
        title: 'Drops rows',
        text: 'The last page is never sent [1].',
        references: [{ kind: 'lines', path: 'server/export.ts', at: 'head', start: 20, end: 20 }],
        labels: [],
        needsYou: true,
        important: false,
      },
      {
        prKey: 'o/r#1',
        key: 'i1',
        reportKey: 'r1',
        runId: 'run-1',
        code: { base: 'b1', head: 'h1', snapshot: false },
        at: '2026-12-12T10:05:00Z',
      },
    ),
    ...extra,
  }
}
