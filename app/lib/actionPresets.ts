import type { ActionMode } from '@core/actions/action'

export interface ActionPreset {
  name: string
  description: string
  command: string
  mode: ActionMode
}

// The whole prompt sits inside the command's double quotes, so its variables stay data.
const REVIEW_PROMPT =
  'Review PR #$RVU_PR_NUMBER in $RVU_REPO. Read the diff with gh pr diff $RVU_PR_NUMBER and the discussion with ' +
  'gh pr view $RVU_PR_NUMBER --comments. List bugs and risky changes, most serious first.'

/**
 * Examples the action editor offers to start from. Picking one only copies its text
 * into the editor, so nothing remembers which preset an action came from. Each one
 * works wherever the run happens, since that is usually not the PR's branch.
 */
export const ACTION_PRESETS: readonly ActionPreset[] = [
  {
    name: 'Review with Claude Code',
    description: 'Opus at high effort reviews the diff with you',
    command: `claude --model opus --effort high "${REVIEW_PROMPT}"`,
    mode: 'interactive',
  },
  {
    name: 'Review with Codex',
    description: 'Codex at high reasoning effort reviews the diff with you',
    command: `codex -m gpt-6.2-sol -c model_reasoning_effort=high "${REVIEW_PROMPT}"`,
    mode: 'interactive',
  },
  {
    name: 'Summarize with Claude Code',
    description: 'A few bullet points on what the PR changes and why',
    command:
      '{ gh pr view "$RVU_PR_NUMBER"; gh pr diff "$RVU_PR_NUMBER"; } | ' +
      'claude -p --model sonnet --effort low "Summarize what this PR changes and why, in a few bullet points."',
    mode: 'background',
  },
  {
    name: 'Commits in this PR',
    description: 'Each commit with the files it touched',
    command:
      'git fetch -q origin "$RVU_BASE_BRANCH" "pull/$RVU_PR_NUMBER/head" && ' +
      'git log --stat "origin/$RVU_BASE_BRANCH..$RVU_HEAD_SHA"',
    mode: 'background',
  },
  {
    name: 'Who knows these files',
    description: 'Who has committed most to the files this PR touches',
    command:
      String.raw`gh pr diff "$RVU_PR_NUMBER" --name-only | tr '\n' '\0' | ` +
      'xargs -0 git shortlog -sn --no-merges HEAD -- | head -n 15',
    mode: 'background',
  },
  {
    name: 'Check out and test',
    description: 'Switches the checkout to the PR’s branch, then runs pnpm test',
    command: 'gh pr checkout "$RVU_PR_NUMBER" && CI=1 pnpm test',
    mode: 'background',
  },
]
