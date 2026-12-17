import type { PullRequest } from '@core/domain/types'
import { hasAllPushed, type LocalWorktree, type Worktree } from '@core/domain/worktrees'
import { useAgentRuns } from './useAgentRuns'
import { useAppDialogs, type RunPlace } from './useAppDialogs'
import { useWorktrees } from './useWorktrees'
import { historyOf } from './workspace/history'

/** Which folder a run works in, which the viewer is only asked when it isn't clear. */
export function useRunPlace() {
  const { worktreesWith, withStatus } = useWorktrees()
  const { isCopyInUse } = useAgentRuns()
  const { askPlace } = useAppDialogs()

  /** How worktrees stand against the PR's head, which may have to be fetched to count the commits to it. */
  async function standing(worktrees: Worktree[], pr: PullRequest): Promise<LocalWorktree[]> {
    const history = historyOf(pr.repo)
    // Without it, nothing is counted, and the folder is just not at the newest commit.
    await history.ensure([pr.headOid]).catch(() => {})

    return Promise.all(worktrees.map(worktree => withStatus(worktree, pr.repo, pr.headOid)))
  }

  /**
   * The folder the PR is checked out in, or none of the viewer's when it's checked out nowhere. Asks when there are
   * several, and when the only one misses pushed commits that rvu's copy would have. Null when the viewer decided
   * against it.
   */
  async function choosePlace(
    pr: PullRequest,
    title: string,
    { copyWillDo }: { copyWillDo: boolean },
  ): Promise<RunPlace | null> {
    const found = await worktreesWith(pr)
    const [first, ...others] = found
    if (!first) return { folder: null }

    const isOnly = others.length === 0
    if (isOnly && (!copyWillDo || first.head === pr.headOid)) return { folder: first.path }

    const worktrees = await standing(found, pr)
    if (isOnly && worktrees.every(worktree => hasAllPushed(worktree, pr))) return { folder: first.path }

    const copyState = (await isCopyInUse(pr.key)) ? 'in use' : 'newest'
    return askPlace({ title, pr, worktrees, copy: copyWillDo ? copyState : null })
  }

  return { choosePlace }
}
