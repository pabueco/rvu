import { sessionCommand, type TerminalSession } from '@core/actions/session'
import type { Finding } from '@core/agents/findings'
import { CONTINUE_ICON } from '~/lib/badges'
import { useAgentFindings } from './useAgentFindings'
import { useAgentReviews } from './useAgentReviews'
import { useAttempt } from './useAttempt'
import { useCopy } from './useCopy'
import { usePrActions } from './usePrActions'
import { outsideValues } from './workspace/runProcess'

/** A menu item or a button: the ⋯ menus show these as items, Agent › Questions as buttons. */
export interface SessionAction {
  label: string
  icon: string
  onSelect: () => void
}

/** What can be done with an agent's session: continue it in rvu's own terminal, or copy its command for another. */
export function useSessionActions() {
  const { continueSession } = usePrActions()
  const { terminalSession } = useAgentReviews()
  const { agreeWith } = useAgentFindings()
  const copy = useCopy()
  const attempt = useAttempt()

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

  /** Continues the session of the finding's review, and agrees once it goes on. */
  async function continueInTerminal(finding: Finding) {
    const session = terminalSession(finding.found.reviewId)
    if (session && (await continueSession(session))) await agreeWith(finding, null)
  }

  return { sessionItems, copySessionCommand, continueInTerminal }
}
