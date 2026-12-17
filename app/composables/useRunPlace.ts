import type { PullRequest } from '@core/domain/types'
import { folderName, hasAllPushed, worktreeSync, type LocalWorktree } from '@core/domain/worktrees'
import { versionNote } from '@core/views/localSync'
import { useAppDialogs, type Choice } from './useAppDialogs'
import { useWorktrees } from './useWorktrees'

/** Where a run works: a folder of the viewer's, or rvu's own copy of the PR when it's null. */
export interface RunPlace {
  folder: string | null
}

const OWN_COPY: Choice<RunPlace> = {
  label: 'rvu’s own copy',
  icon: 'i-lucide-folder-git-2',
  value: { folder: null },
}

const folderChoice = (worktree: LocalWorktree, pr: PullRequest): Choice<RunPlace> => ({
  label: folderName(worktree.path),
  icon: 'i-lucide-folder',
  note: versionNote(worktreeSync(worktree, pr)),
  value: { folder: worktree.path },
})

/** Which folder a run works in, which the viewer is only asked when it isn't clear. */
export function useRunPlace() {
  const { worktreesWith, withStatus } = useWorktrees()
  const { choose } = useAppDialogs()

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

    // A folder without the PR's head can't count the commits to it, and then it's just not at the newest one.
    const worktrees = await Promise.all(found.map(worktree => withStatus(worktree, pr.repo, pr.headOid)))
    if (isOnly && worktrees.every(worktree => hasAllPushed(worktree, pr))) return { folder: first.path }

    const folders = worktrees.map(worktree => folderChoice(worktree, pr))
    return choose({
      title,
      description: isOnly
        ? `The folder #${pr.number} is checked out in misses pushed commits.`
        : `#${pr.number} is checked out in ${found.length} folders.`,
      choices: copyWillDo ? [...folders, OWN_COPY] : folders,
    })
  }

  return { choosePlace }
}
