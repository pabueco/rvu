import type { Action, ActionMode } from '@core/actions/action'
import type { Checkout } from '@core/actions/checkouts'
import { AGENT_ICON } from './badges'

/** How an action runs, as it is shown wherever the viewer picks, lists or starts one. */
export const ACTION_MODES: Record<ActionMode, { icon: string; label: string; menuLabel: string; description: string }> =
  {
    background: {
      icon: 'i-lucide-play',
      label: 'Background',
      menuLabel: 'In the background',
      description: 'Runs quietly, and tells you when it’s done',
    },
    terminal: {
      icon: 'i-lucide-square-terminal',
      label: 'Terminal',
      menuLabel: 'In a terminal',
      description: 'Opens a terminal you type into',
    },
  }

/** A prompt shows the agent, and a command how it runs. */
export const actionIcon = (action: Pick<Action, 'does' | 'mode'>): string =>
  action.does === 'prompt' ? AGENT_ICON : ACTION_MODES[action.mode].icon

/** rvu's own show the folder they check out to, and the viewer's actions look as they do elsewhere. */
export const checkoutIcon = ({ action, folder }: Checkout): string =>
  folder === null ? actionIcon(action) : 'i-lucide-folder'
