import type { Action, ActionMode } from '@core/actions/action'
import { AGENT_ICON } from './badges'

/** How an action runs, as it is shown wherever the viewer picks, lists or starts one. */
export const ACTION_MODES: Record<ActionMode, { icon: string; label: string; menuLabel: string; description: string }> =
  {
    background: {
      icon: 'i-lucide-play',
      label: 'Background',
      menuLabel: 'Background',
      description: 'Runs quietly, and tells you when it’s done',
    },
    terminal: {
      icon: 'i-lucide-square-terminal',
      label: 'Terminal',
      menuLabel: 'Terminal',
      description: 'Opens a terminal you type into',
    },
  }

/** A prompt shows the agent, and a command how it runs. */
export const actionIcon = (action: Action): string =>
  action.does === 'prompt' ? AGENT_ICON : ACTION_MODES[action.mode].icon
