import { isRunning, type ActionRun, type NewRun } from '@core/actions/run'
import { continuedBy, sessionCommand, type TerminalSession } from '@core/actions/session'
import { agentSessionOf } from '@core/agents/agent'
import type { Report } from '@core/agents/reports'
import { repoOfPrKey, type PullRequest } from '@core/domain/types'
import { folderName } from '@core/domain/worktrees'
import { CONTINUE_ICON, SHOW_SESSION_ICON } from '~/lib/badges'
import { useActionRuns } from './useActionRuns'
import { useAgentQuestions } from './useAgentQuestions'
import { useAppDialogs } from './useAppDialogs'
import { useAttempt } from './useAttempt'
import { useCopy } from './useCopy'
import { usePreferences } from './usePreferences'
import { useRunPanel } from './useRunPanel'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import { outsideValues } from './workspace/runProcess'
import { findRun, openRunOf } from './workspace/runRecords'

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
  const { launch } = useActionRuns()
  const { showGoing } = useRunPanel()
  const { isCheckedOutIn, isGone, isOwnCopy } = useWorktrees()
  const { isWorkingIn } = useAgentQuestions()
  const { confirm } = useAppDialogs()
  const toast = useToast()
  const copy = useCopy()
  const attempt = useAttempt()

  const refuse = (title: string) => toast.add({ title, color: 'error' })

  /** Asks before a session goes on in a folder of the user's that has another branch by now. */
  async function mayContinueIn({ session: { folder }, run }: TerminalSession, pr: PullRequest): Promise<boolean> {
    const checksOutPr = run && actions.value.find(action => action.id === run.actionId)?.checksOutPr
    // rvu's copy has no branch, and an action that checks the PR out started on another one.
    if (isOwnCopy(folder) || checksOutPr) return true
    if (await isCheckedOutIn(folder, pr)) return true

    return confirm({
      title: `${folderName(folder)} is on another branch now`,
      description: 'Continue there anyway?',
      confirm: 'Continue',
    })
  }

  /**
   * Goes on with an agent's session in the run panel, in the folder it ran in, or shows it when it's still open
   * there.
   */
  async function continueSession(terminalSession: TerminalSession) {
    const { session, agentName, command, prKey, name, run } = terminalSession
    const { agentId, sessionId, folder } = session
    const pr = snapshots.value.get(prKey)?.pr
    if (!pr) {
      refuse('That PR isn’t stored any more, so its session can’t continue.')
      return
    }

    if (!openRunOf(sessionId) && !(await mayContinueIn(terminalSession, pr))) return

    // After the question, as a follow-up or a second click may have started it meanwhile.
    if (isWorkingIn(sessionId)) {
      refuse('The agent is still working in this session. Continue once it’s done.')
      return
    }

    const open = openRunOf(sessionId)
    if (open) {
      showGoing(open)
      return
    }

    const agent = { id: agentId, name: agentName, sessionId }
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
      ofInspection: false,
    }
    await launch(continued, pr, begin =>
      begin({ folder, code: null, items: continued.items, agent, sessionId, env: {}, prompt: null }),
    )
  }

  async function copySessionCommand(terminalSession: TerminalSession) {
    await attempt(async () => {
      const values = await outsideValues(terminalSession.session.sessionId)
      await copy(sessionCommand(terminalSession, values), 'session command')
    })
  }

  const continueAction = (session: TerminalSession): SessionAction => ({
    label: 'Continue in terminal',
    icon: CONTINUE_ICON,
    onSelect: () => void continueSession(session),
  })

  const copyAction = (session: TerminalSession): SessionAction => ({
    label: 'Copy session command',
    icon: 'i-lucide-terminal',
    onSelect: () => void copySessionCommand(session),
  })

  /** A question's. None without a session. */
  const sessionItems = (session: TerminalSession | null): SessionAction[] =>
    session ? [copyAction(session), continueAction(session)] : []

  /**
   * The session a run or a report comes from. Null when rvu doesn't know it, its folder or agent is gone, or the agent
   * can't continue one. rvu's copy of a PR goes once it closed.
   */
  function sessionBehind(made: ActionRun | Report, run: ActionRun | null): TerminalSession | null {
    const session = agentSessionOf(made)
    const { prKey, actionName } = made
    if (!session || isGone(session.folder, repoOfPrKey(prKey))) return null
    if (isOwnCopy(session.folder) && snapshots.value.get(prKey)?.pr.status !== 'open') return null

    return continuedBy(agents.value, session, { prKey, name: actionName, run })
  }

  /** Continues the session, or shows it while it's open. None while it works in the background, with nothing to type into. */
  function goOn(made: ActionRun | Report, run: ActionRun | null): SessionAction | null {
    const open = made.agent?.sessionId ? openRunOf(made.agent.sessionId) : null
    if (open?.mode === 'background') return null
    if (open) return { label: 'Show session', icon: SHOW_SESSION_ICON, onSelect: () => showGoing(open) }

    const session = sessionBehind(made, run)
    return session && continueAction(session)
  }

  /** None while the run goes, as it's on screen already. */
  const runSession = (run: ActionRun) => (isRunning(run) ? null : goOn(run, run))

  function copyRunSession(run: ActionRun): SessionAction | null {
    const session = isRunning(run) ? null : sessionBehind(run, run)
    return session && copyAction(session)
  }

  /** From what the report keeps, as its run may have been trimmed. */
  const reportSession = (report: Report) => goOn(report, findRun(report.runId))

  return { sessionItems, runSession, copyRunSession, reportSession }
}
