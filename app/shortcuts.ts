import type { RegisterableHotkey } from '@tanstack/vue-hotkeys'

export type ShortcutId =
  | 'nextThread' | 'previousThread' | 'nextNeedingYou' | 'goBack' | 'goForward'
  | 'goInbox' | 'goWaiting' | 'goDrafts' | 'goActions' | 'goOverview' | 'openHighlighted' | 'goMainThread' | 'goPrView' | 'goConversation' | 'goFiles' | 'goStack' | 'toggleSeen' | 'toggleSelecting'
  | 'filterAll' | 'filterMine' | 'filterReviewing'
  | 'reply' | 'reviewComment' | 'reviewApprove' | 'reviewRequestChanges' | 'resolve' | 'markDone' | 'toggleReplyPlacement' | 'toggleSplitPreview'
  | 'openPr' | 'openThread' | 'openOnGitHub' | 'openInEditor'
  | 'copyBranch' | 'copyCheckout' | 'copyPrLink' | 'copyGitHubLink' | 'copyTitle'
  | 'commandBar' | 'showShortcuts' | 'openSettings' | 'reload' | 'refreshPr' | 'toggleSidebar' | 'toggleRunPanel'
  | 'zoomIn' | 'zoomOut' | 'zoomReset' | 'contentTextLarger' | 'contentTextSmaller'

export type ShortcutKeys = string | string[]

export interface Shortcut {
  id: ShortcutId
  /** A chord, or an array for a sequence pressed one key after another. */
  keys: RegisterableHotkey
  /** Also trigger it, without being shown. For a key that differs between keyboard layouts. */
  aliases?: RegisterableHotkey[]
  /** Leave it to a focused editor or terminal, where the key already means something. */
  ignoreInputs?: boolean
  label: string
  group: string
}

/**
 * Every global shortcut, for registering them and for showing them. A sequence's
 * first key also fires any shortcut on that key alone, so a key that starts a
 * sequence can't have one (`shortcuts.test.ts` holds this).
 */
export const SHORTCUTS: Shortcut[] = [
  { id: 'nextThread', keys: 'J', label: 'Next item in the list', group: 'Navigate' },
  { id: 'previousThread', keys: 'K', label: 'Previous item in the list', group: 'Navigate' },
  { id: 'nextNeedingYou', keys: 'N', label: 'Next thread that needs you, file you haven’t seen, run you haven’t read, or PR that’s your move', group: 'Navigate' },
  // As in a browser. Cmd+← and Cmd+[ also move the cursor and outdent in the editor.
  { id: 'goBack', keys: 'Mod+ArrowLeft', aliases: ['Mod+['], ignoreInputs: true, label: 'Go back', group: 'Navigate' },
  { id: 'goForward', keys: 'Mod+ArrowRight', aliases: ['Mod+]'], ignoreInputs: true, label: 'Go forward', group: 'Navigate' },
  { id: 'goInbox', keys: ['G', 'I'], label: 'Go to Inbox', group: 'Navigate' },
  { id: 'goWaiting', keys: ['G', 'W'], label: 'Go to Waiting', group: 'Navigate' },
  { id: 'goDrafts', keys: ['G', 'D'], label: 'Go to Drafts', group: 'Navigate' },
  { id: 'goActions', keys: ['G', 'A'], label: 'Go to Actions', group: 'Navigate' },
  { id: 'goOverview', keys: ['G', 'O'], label: 'Go to the Overview', group: 'Navigate' },
  { id: 'openHighlighted', keys: 'Enter', label: 'Open the highlighted row on the Overview', group: 'Navigate' },
  { id: 'goMainThread', keys: ['G', 'M'], label: 'Go to the PR’s main thread', group: 'Navigate' },
  { id: 'goPrView', keys: ['G', 'P'], label: 'Open the thread in PR view', group: 'Navigate' },
  { id: 'goConversation', keys: ['G', 'C'], label: 'Show the PR’s conversation', group: 'Navigate' },
  { id: 'goFiles', keys: ['G', 'F'], label: 'Show the PR’s changed files', group: 'Navigate' },
  { id: 'goStack', keys: ['G', 'S'], label: 'Show the PR’s stack', group: 'Navigate' },
  { id: 'toggleSelecting', keys: 'X', label: 'Select PRs in the stack or on the Overview to change together', group: 'Navigate' },
  { id: 'filterAll', keys: ['F', 'A'], label: 'Show everything', group: 'Navigate' },
  { id: 'filterMine', keys: ['F', 'M'], label: 'Show only my PRs', group: 'Navigate' },
  { id: 'filterReviewing', keys: ['F', 'R'], label: 'Show only PRs I’m reviewing', group: 'Navigate' },

  { id: 'reply', keys: ['R', 'R'], label: 'Reply', group: 'Thread' },
  { id: 'reviewComment', keys: ['R', 'C'], label: 'Review the PR with a comment', group: 'Thread' },
  { id: 'reviewApprove', keys: ['R', 'A'], label: 'Review the PR with an approval', group: 'Thread' },
  { id: 'reviewRequestChanges', keys: ['R', 'X'], label: 'Review the PR and request changes', group: 'Thread' },
  { id: 'resolve', keys: 'E', label: 'Resolve or unresolve', group: 'Thread' },
  { id: 'markDone', keys: 'D', label: 'Mark done locally, or undo it', group: 'Thread' },
  { id: 'toggleSeen', keys: 'V', label: 'Mark the file seen, or not', group: 'Files' },
  { id: 'toggleReplyPlacement', keys: 'Mod+\\', label: 'Move the reply section', group: 'Thread' },
  { id: 'toggleSplitPreview', keys: 'Mod+Shift+P', label: 'Show or hide the preview next to the editor', group: 'Thread' },

  { id: 'openPr', keys: ['O', 'B'], label: 'Open PR in the browser', group: 'Open' },
  { id: 'openThread', keys: ['O', 'T'], label: 'Open thread in the browser', group: 'Open' },
  { id: 'openOnGitHub', keys: ['O', 'G'], label: 'Open PR on GitHub', group: 'Open' },
  { id: 'openInEditor', keys: ['O', 'E'], label: 'Open file in editor', group: 'Open' },

  { id: 'copyBranch', keys: ['C', 'B'], label: 'Copy branch name', group: 'Copy' },
  { id: 'copyCheckout', keys: ['C', 'C'], label: 'Copy checkout command', group: 'Copy' },
  { id: 'copyPrLink', keys: ['C', 'L'], label: 'Copy link to PR', group: 'Copy' },
  { id: 'copyGitHubLink', keys: ['C', 'G'], label: 'Copy link to GitHub', group: 'Copy' },
  { id: 'copyTitle', keys: ['C', 'T'], label: 'Copy title', group: 'Copy' },

  { id: 'commandBar', keys: 'Mod+K', label: 'Open the command bar', group: 'App' },
  { id: 'showShortcuts', keys: '?', label: 'Show keyboard shortcuts', group: 'App' },
  { id: 'openSettings', keys: 'Mod+,', label: 'Open settings', group: 'App' },
  // As in a browser: what's on screen, or with Shift, everything.
  { id: 'refreshPr', keys: 'Mod+R', label: 'Refresh this PR', group: 'App' },
  { id: 'reload', keys: 'Mod+Shift+R', label: 'Reload everything', group: 'App' },
  { id: 'toggleSidebar', keys: 'Mod+B', label: 'Show or hide the sidebar', group: 'App' },
  { id: 'toggleRunPanel', keys: 'Mod+J', label: 'Show or hide the runs', group: 'App' },
  // The aliases cover what these keys type elsewhere. Unshifted, a German keyboard has
  // `+`. With Shift, a US keyboard types `+` and `_`, and a German one `*` and `_`.
  { id: 'zoomIn', keys: 'Mod+=', aliases: ['Mod++'], label: 'Zoom in', group: 'App' },
  { id: 'zoomOut', keys: 'Mod+-', label: 'Zoom out', group: 'App' },
  { id: 'zoomReset', keys: 'Mod+0', label: 'Reset zoom', group: 'App' },
  { id: 'contentTextLarger', keys: 'Mod+Shift+=', aliases: ['Mod+Shift++', 'Mod+Shift+*'], label: 'Make thread text larger', group: 'App' },
  { id: 'contentTextSmaller', keys: 'Mod+Shift+-', aliases: ['Mod+Shift+_'], label: 'Make thread text smaller', group: 'App' },
]

/** What the command bar offers at any time. Keys like `j` only make sense as keys. */
export const APP_COMMANDS: ShortcutId[] = [
  'goInbox', 'goWaiting', 'goDrafts', 'goActions', 'toggleRunPanel', 'toggleReplyPlacement', 'toggleSplitPreview', 'toggleSidebar', 'reload', 'openSettings', 'showShortcuts',
  'zoomIn', 'zoomOut', 'zoomReset', 'contentTextLarger', 'contentTextSmaller',
]

/** What it offers with a PR open. */
export const PR_COMMANDS: ShortcutId[] = [
  'goMainThread', 'goConversation', 'goFiles', 'goStack', 'refreshPr', 'openPr', 'openOnGitHub', 'copyBranch', 'copyCheckout', 'copyPrLink', 'copyGitHubLink', 'copyTitle',
]

export type EditorShortcutId = 'send' | 'sendAlternative' | 'leaveEditor'

/** Handled by the editor itself, and listed so the reference is complete. */
export const EDITOR_SHORTCUTS: { id: EditorShortcutId, keys: ShortcutKeys, label: string }[] = [
  { id: 'send', keys: 'Mod+Enter', label: 'Send, or add to your review' },
  { id: 'sendAlternative', keys: 'Mod+Shift+Enter', label: 'The other way: after the next push, as a review, or now' },
  { id: 'leaveEditor', keys: 'Escape', label: 'Leave the editor' },
]

export function findShortcut(id: ShortcutId | EditorShortcutId): { label: string, keys: ShortcutKeys } {
  const { label, keys } = [...SHORTCUTS, ...EDITOR_SHORTCUTS].find(s => s.id === id)!
  return { label, keys: keys as ShortcutKeys }
}

export function shortcutKeys(id: ShortcutId | EditorShortcutId): ShortcutKeys {
  return findShortcut(id).keys
}
