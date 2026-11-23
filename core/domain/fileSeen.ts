// Which files the viewer has seen. The host keeps that for its own version of each file,
// as GitHub's "Viewed" checkbox does, so seen matches the browser. Content that's only
// on this machine has no place on the host, so marks on it are kept here.
import { contentKey, type FileChange } from './prFiles'

/** The host's word for one path, which it only knows about its own version. */
export type ViewedState = 'viewed' | 'unviewed' | 'dismissed'

/** Changed means seen before, but what's here now hasn't been. */
export type SeenState = 'seen' | 'unseen' | 'changed'

export interface SeenContext {
  /** The host's version of the PR's files, by path. */
  remote: ReadonlyMap<string, FileChange>
  /** Paths missing here count as unviewed. */
  viewed: Readonly<Record<string, ViewedState>>
  /** Content marked seen on this machine, by path. A newer mark replaces an older one. */
  localMarks: Readonly<Record<string, string>>
}

/** Whether the host has this very content, so its viewed state is about it. */
export function onHost(file: FileChange, remote: SeenContext['remote']): boolean {
  const hosted = remote.get(file.path)
  return hosted !== undefined && contentKey(hosted) === contentKey(file)
}

export function seenState(file: FileChange, { remote, viewed, localMarks }: SeenContext): SeenState {
  const host = viewed[file.path] ?? 'unviewed'
  const mark = localMarks[file.path]
  // A local mark on the host's content is one a push hasn't handed over yet.
  if (mark === contentKey(file)) return 'seen'
  if (onHost(file, remote)) {
    if (host === 'viewed') return 'seen'
    return host === 'dismissed' ? 'changed' : 'unseen'
  }
  // The host's verdict is about its version, which differs from this one.
  return host !== 'unviewed' || mark !== undefined ? 'changed' : 'unseen'
}

/**
 * Paths whose local mark is on content the host has now, after a push. Each mark goes
 * to the host once, where it isn't viewed already, and is then dropped here.
 */
export function pushedSeenMarks({
  remote,
  viewed,
  localMarks,
}: SeenContext): { path: string; viewedOnHost: boolean }[] {
  return Object.entries(localMarks).flatMap(([path, mark]) => {
    const hosted = remote.get(path)
    return hosted && contentKey(hosted) === mark ? [{ path, viewedOnHost: viewed[path] === 'viewed' }] : []
  })
}
