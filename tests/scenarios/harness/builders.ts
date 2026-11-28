import type { ActionRun } from '@core/actions/run'
import { newDraft, type Draft } from '@core/drafts/drafts'
import type { FileChange } from '@core/domain/prFiles'
import type { Actor, ConvEvent, PullRequest, PullSnapshot, ThreadRecord } from '@core/domain/types'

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

/** A run that succeeded and was read, as one the app stored in an earlier session. */
export function finishedRun(id: string, startedAt: string, extra: Partial<ActionRun> = {}): ActionRun {
  return {
    id,
    actionId: 'a1',
    actionName: 'Test',
    command: 'pnpm test',
    mode: 'background',
    prKey: 'o/r#1',
    prTitle: '',
    startedAt,
    end: { status: 'succeeded', at: startedAt },
    readAt: startedAt,
    dismissed: false,
    ...extra,
  }
}
