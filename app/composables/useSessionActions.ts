import { sessionCommand, type TerminalSession } from '@core/agents/variables'
import { editorOpen } from '~/platform/tauri'
import { useAttempt } from './useAttempt'
import { useCopy } from './useCopy'
import { usePreferences } from './usePreferences'

/** A menu item or a button: the ⋯ menus show these as items, Agent › Questions as buttons. */
export interface SessionAction {
  label: string
  icon: string
  onSelect: () => void
}

/** What can be done with an agent's session: copy its command, or continue it through the user's terminal command. */
export function useSessionActions() {
  const { terminalCommand } = usePreferences()
  const copy = useCopy()
  const attempt = useAttempt()

  /** Runs the user's terminal command, or copies the session's command when none is set. False when copying failed. */
  async function continueSession(session: TerminalSession): Promise<boolean> {
    const command = sessionCommand(session)
    if (!terminalCommand.value) return copy(command, 'session command')

    // A variable, never text put into the command: the folder's path could hold anything.
    await editorOpen({ kind: 'shell', command: terminalCommand.value }, session.worktree, {
      RVU_SESSION_COMMAND: command,
    })
    return true
  }

  /** "Copy session command", and "Continue in terminal" once a terminal command is set. None without a session. */
  function sessionItems(session: TerminalSession | null): SessionAction[] {
    if (!session) return []

    const items: SessionAction[] = [
      {
        label: 'Copy session command',
        icon: 'i-lucide-terminal',
        onSelect: () => void copy(sessionCommand(session), 'session command'),
      },
    ]
    if (terminalCommand.value) {
      items.push({
        label: 'Continue in terminal',
        icon: 'i-lucide-square-arrow-out-up-right',
        onSelect: () => void attempt(() => continueSession(session)),
      })
    }
    return items
  }

  return { sessionItems, continueSession }
}
