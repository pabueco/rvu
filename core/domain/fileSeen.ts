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
  /** Content marked seen on this machine: each path's content keys. */
  localMarks: ReadonlyMap<string, ReadonlySet<string>>
}

/** Whether the host has this very content, so its viewed state is about it. */
export function onHost(file: FileChange, remote: SeenContext['remote']): boolean {
  const hosted = remote.get(file.path)
  return hosted !== undefined && contentKey(hosted) === contentKey(file)
}

export function seenState(file: FileChange, { remote, viewed, localMarks }: SeenContext): SeenState {
  const host = viewed[file.path] ?? 'unviewed'
  const marks = localMarks.get(file.path)
  // A local mark on the host's content is one a push hasn't handed over yet.
  if (marks?.has(contentKey(file))) return 'seen'
  if (onHost(file, remote)) {
    if (host === 'viewed') return 'seen'
    return host === 'dismissed' ? 'changed' : 'unseen'
  }
  // The host's verdict is about its version, which differs from this one.
  return host !== 'unviewed' || marks?.size ? 'changed' : 'unseen'
}

export interface LocalMark {
  path: string
  contentKey: string
}

/**
 * Local marks on content the host has now, after a push. Each goes to the host once,
 * where it isn't viewed already, and is then dropped here.
 */
export function pushedSeenMarks({ remote, viewed, localMarks }: SeenContext): (LocalMark & { viewedOnHost: boolean })[] {
  const pushed: (LocalMark & { viewedOnHost: boolean })[] = []
  for (const [path, keys] of localMarks) {
    const hosted = remote.get(path)
    if (hosted && keys.has(contentKey(hosted))) {
      pushed.push({ path, contentKey: contentKey(hosted), viewedOnHost: viewed[path] === 'viewed' })
    }
  }
  return pushed
}
