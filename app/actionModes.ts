import type { ActionMode } from '@core/actions/action'

/** How an action runs, as it is shown wherever the viewer picks, lists or starts one. */
export const ACTION_MODES: Record<ActionMode, { icon: string; label: string; menuLabel: string; description: string }> =
  {
    background: {
      icon: 'i-lucide-play',
      label: 'Background',
      menuLabel: 'Background',
      description: 'Runs quietly, and tells you when it’s done',
    },
    interactive: {
      icon: 'i-lucide-square-terminal',
      label: 'Interactive',
      menuLabel: 'Interactive terminal',
      description: 'Opens a terminal you type into',
    },
  }
