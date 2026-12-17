import { isRunning, type NewRun } from '@core/actions/run'
import { continuedBy, sessionCommand, type TerminalSession } from '@core/actions/session'
import type { Finding } from '@core/agents/findings'
import type { Report } from '@core/agents/reports'
import type { PullRequest } from '@core/domain/types'
import { folderName } from '@core/domain/worktrees'
import { CONTINUE_ICON, SHOW_SESSION_ICON } from '~/lib/badges'
import { useActionRuns } from './useActionRuns'
import { useAgentFindings } from './useAgentFindings'
import { useAgentQuestions } from './useAgentQuestions'
import { useAgentReviews } from './useAgentReviews'
import { useAppDialogs } from './useAppDialogs'
import { useAttempt } from './useAttempt'
import { useCopy } from './useCopy'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import { outsideValues } from './workspace/runProcess'

/** A menu item or a button: the ⋯ menus show these as items, the Agent tab's panes as buttons. */
export interface SessionAction {
  label: string
  icon: string
  onSelect: () => void
}

/** What can be done with an agent's session: continue it in rvu's own terminal, or copy its command for another. */
export function useSessionActions() {
  const { actions, agents } = usePreferences()
  const { snapshots } = useWorkspace()
  const { runs, launch, showGoing } = useActionRuns()
  const { checkedOutIn, gitPath, isOwnCopy } = useWorktrees()
  const { isWorkingIn } = useAgentQuestions()
  const { confirm } = useAppDialogs()
  const toast = useToast()
  const { terminalSession } = useAgentReviews()
  const { agreeWith } = useAgentFindings()
  const copy = useCopy()
  const attempt = useAttempt()

  const refuse = (title: string) => toast.add({ title, color: 'error' })

  const openRunOf = (sessionId: string) =>
    runs.value.find(run => isRunning(run) && run.agent?.sessionId === sessionId) ?? null

  /** Asks before a session goes on in a folder of the viewer's that has another branch by now. */
  async function mayContinueIn({ folder, run }: TerminalSession, pr: PullRequest): Promise<boolean> {
    const checksOutPr = run && actions.value.find(action => action.id === run.actionId)?.checksOutPr
    // rvu's copy has no branch, and an action that checks the PR out started on another one.
    if (isOwnCopy(folder) || checksOutPr) return true
    if ((await checkedOutIn(pr)) === gitPath(folder, pr.repo)) return true

    return confirm({
      title: `${folderName(folder)} is on another branch now`,
      description: 'Continue there anyway?',
      confirm: 'Continue',
    })
  }

  /**
   * Goes on with an agent's session in the run panel, in the folder it ran in, or shows it when it's still open
   * there. False when the viewer decided against it, or it couldn't start.
   */
  async function continueSession(session: TerminalSession): Promise<boolean> {
    const { agent, command, folder, prKey, name, run } = session
    if (isWorkingIn(agent.sessionId)) {
      refuse('The agent is still working in this session. Continue once it’s done.')
      return false
    }

    const pr = snapshots.value.get(prKey)?.pr
    if (!pr) {
      refuse('That PR isn’t stored any more, so its session can’t continue.')
      return false
    }

    if (!openRunOf(agent.sessionId) && !(await mayContinueIn(session, pr))) return false

    // Looked up again, as a second click may have started it meanwhile.
    const open = openRunOf(agent.sessionId)
    if (open) {
      showGoing(open)
      return true
    }

    const continued: NewRun = {
      actionId: run?.actionId ?? 'session',
      actionName: name,
      command,
      mode: 'terminal',
      prKey,
      prTitle: pr.title,
      folder,
      agent,
      note: run?.note ?? '',
      items: run?.items ?? [],
      code: null,
    }
    const runId = await launch(continued, pr, { env: {}, sessionId: agent.sessionId, prompt: null, files: {} })
    return runs.value.some(({ id, end }) => id === runId && end === null)
  }

  async function copySessionCommand(session: TerminalSession) {
    await attempt(async () => {
      const values = await outsideValues(session.agent.sessionId)
      await copy(sessionCommand(session, values), 'session command')
    })
  }

  /** None without a session. */
  function sessionItems(session: TerminalSession | null): SessionAction[] {
    if (!session) return []

    return [
      {
        label: 'Copy session command',
        icon: 'i-lucide-terminal',
        onSelect: () => void copySessionCommand(session),
      },
      {
        label: 'Continue in terminal',
        icon: CONTINUE_ICON,
        onSelect: () => void continueSession(session),
      },
    ]
  }

  /**
   * Continues the session that made the report, or shows it while it's open. From what the report keeps, as its run may
   * have been trimmed. None when rvu doesn't know its session, or its agent is gone or can't continue one.
   */
  function reportSession({ agent, folder, prKey, runId, actionName }: Report): SessionAction | null {
    if (!agent?.sessionId || !folder) return null

    const open = openRunOf(agent.sessionId)
    if (open) return { label: 'Show session', icon: SHOW_SESSION_ICON, onSelect: () => showGoing(open) }

    const run = runs.value.find(({ id }) => id === runId) ?? null
    const session = continuedBy(agents.value, agent.id, agent.sessionId, { folder, prKey, name: actionName, run })
    if (!session) return null

    return { label: 'Continue in terminal', icon: CONTINUE_ICON, onSelect: () => void continueSession(session) }
  }

  /** Continues the session of the finding's review, and agrees once it goes on. */
  async function continueInTerminal(finding: Finding) {
    const session = terminalSession(finding.found.reviewId)
    if (session && (await continueSession(session))) await agreeWith(finding, null)
  }

  return { sessionItems, reportSession, copySessionCommand, continueSession, continueInTerminal }
}
