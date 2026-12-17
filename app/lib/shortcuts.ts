import type { RegisterableHotkey } from '@tanstack/vue-hotkeys'

export type ShortcutId =
  | 'nextThread'
  | 'previousThread'
  | 'nextNeedingYou'
  | 'goBack'
  | 'goForward'
  | 'openHighlighted'
  | 'goInbox'
  | 'goWaiting'
  | 'goActivity'
  | 'goDrafts'
  | 'goDocuments'
  | 'goActions'
  | 'goOverview'
  | 'goWorktrees'
  | 'goMainThread'
  | 'goPrView'
  | 'goConversation'
  | 'goFiles'
  | 'goAgent'
  | 'goStack'
  | 'stackUp'
  | 'stackDown'
  | 'filterAll'
  | 'filterMine'
  | 'filterReviewing'
  | 'toggleSelecting'
  | 'reply'
  | 'reviewComment'
  | 'reviewApprove'
  | 'reviewRequestChanges'
  | 'resolve'
  | 'markDone'
  | 'agree'
  | 'toggleSeen'
  | 'editTitle'
  | 'editDescription'
  | 'openPr'
  | 'openThread'
  | 'openOnGitHub'
  | 'openInEditor'
  | 'openWorktree'
  | 'copyBranch'
  | 'copyCheckout'
  | 'copyLocalCheckout'
  | 'copyPrLink'
  | 'copyGitHubLink'
  | 'copyPrId'
  | 'copyTitle'
  | 'copyForAgent'
  | 'toggleWholeFile'
  | 'toggleSidebar'
  | 'toggleRunPanel'
  | 'toggleReplyPlacement'
  | 'toggleSplitPreview'
  | 'toggleDocumentMarks'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'contentTextLarger'
  | 'contentTextSmaller'
  | 'commandBar'
  | 'find'
  | 'showShortcuts'
  | 'openSettings'
  | 'refreshPr'
  | 'reload'
  | 'addRepo'

export type ShortcutKeys = string | string[]

interface Shortcut {
  id: ShortcutId
  /** A chord, or an array for a sequence pressed one key after another. */
  keys: RegisterableHotkey
  /** Also trigger it, without being shown. For a key that differs between keyboard layouts. */
  aliases?: RegisterableHotkey[]
  /** Leave it to a focused editor or terminal, where the key already means something. */
  ignoreInputs?: boolean
  /** An arrow key that does it too, except in a pane the user clicked into to scroll it. */
  arrowKey?: 'ArrowUp' | 'ArrowDown'
  label: string
  group: string
}

/**
 * Every global shortcut, for registering them and for showing them. A sequence's
 * first key also fires any shortcut on that key alone, so a key that starts a
 * sequence can't have one (`shortcuts.test.ts` holds this).
 */
export const SHORTCUTS: Shortcut[] = [
  { id: 'nextThread', keys: 'J', arrowKey: 'ArrowDown', label: 'Next item in the list', group: 'Navigate' },
  { id: 'previousThread', keys: 'K', arrowKey: 'ArrowUp', label: 'Previous item in the list', group: 'Navigate' },
  {
    id: 'nextNeedingYou',
    keys: 'N',
    label: 'Next thread or item that needs you, file you haven’t seen, run you haven’t read, or PR that’s your move',
    group: 'Navigate',
  },
  {
    id: 'openHighlighted',
    keys: 'Enter',
    label: 'Open the highlighted row on the Overview or Worktrees, or the document in full view',
    group: 'Navigate',
  },
  // As in a browser. Cmd+← and Cmd+[ also move the cursor and outdent in the editor.
  { id: 'goBack', keys: 'Mod+ArrowLeft', aliases: ['Mod+['], ignoreInputs: true, label: 'Go back', group: 'Navigate' },
  {
    id: 'goForward',
    keys: 'Mod+ArrowRight',
    aliases: ['Mod+]'],
    ignoreInputs: true,
    label: 'Go forward',
    group: 'Navigate',
  },
  { id: 'goInbox', keys: ['G', 'I'], label: 'Go to Inbox', group: 'Navigate' },
  { id: 'goWaiting', keys: ['G', 'W'], label: 'Go to Waiting', group: 'Navigate' },
  { id: 'goActivity', keys: ['G', 'H'], label: 'Go to Activity', group: 'Navigate' },
  { id: 'goDrafts', keys: ['G', 'D'], label: 'Go to Drafts', group: 'Navigate' },
  { id: 'goDocuments', keys: ['G', 'R'], label: 'Go to Documents', group: 'Navigate' },
  { id: 'goActions', keys: ['G', 'A'], label: 'Go to Actions', group: 'Navigate' },
  { id: 'goOverview', keys: ['G', 'O'], label: 'Go to the Overview', group: 'Navigate' },
  { id: 'goWorktrees', keys: ['G', 'T'], label: 'Go to Worktrees', group: 'Navigate' },
  { id: 'goMainThread', keys: ['G', 'M'], label: 'Go to the PR’s main thread', group: 'Navigate' },
  { id: 'goPrView', keys: ['G', 'P'], label: 'Open the thread in PR view', group: 'Navigate' },
  { id: 'goConversation', keys: ['G', 'C'], label: 'Show the PR’s conversation', group: 'Navigate' },
  { id: 'goFiles', keys: ['G', 'F'], label: 'Show the PR’s changed files', group: 'Navigate' },
  { id: 'goAgent', keys: ['G', 'E'], label: 'Show what agents reported on the PR', group: 'Navigate' },
  { id: 'goStack', keys: ['G', 'S'], label: 'Open the PR’s stack', group: 'Navigate' },
  { id: 'stackUp', keys: 'Shift+K', label: 'Up the stack', group: 'Navigate' },
  { id: 'stackDown', keys: 'Shift+J', label: 'Down the stack', group: 'Navigate' },

  { id: 'filterAll', keys: ['F', 'A'], label: 'Show everything', group: 'Filter and select' },
  { id: 'filterMine', keys: ['F', 'M'], label: 'Show only my PRs', group: 'Filter and select' },
  { id: 'filterReviewing', keys: ['F', 'R'], label: 'Show only PRs I’m reviewing', group: 'Filter and select' },
  {
    id: 'toggleSelecting',
    keys: 'X',
    label: 'Select PRs in the stack or on the Overview to change together, or dismiss the item on the Agent tab',
    group: 'Filter and select',
  },

  { id: 'reply', keys: ['R', 'R'], label: 'Reply, or comment on the PR from the Agent tab', group: 'Thread and files' },
  { id: 'reviewComment', keys: ['R', 'C'], label: 'Review the PR with a comment', group: 'Thread and files' },
  { id: 'reviewApprove', keys: ['R', 'A'], label: 'Review the PR with an approval', group: 'Thread and files' },
  {
    id: 'reviewRequestChanges',
    keys: ['R', 'X'],
    label: 'Review the PR and request changes',
    group: 'Thread and files',
  },
  // Shift, because it changes the thread on GitHub for everyone, where `d` only hides it from you.
  { id: 'resolve', keys: 'Shift+D', label: 'Resolve or unresolve on GitHub', group: 'Thread and files' },
  {
    id: 'markDone',
    keys: 'D',
    label: 'Mark the thread done locally or the item done, or undo it',
    group: 'Thread and files',
  },
  { id: 'agree', keys: 'A', label: 'Agree with the item on the Agent tab, or undo it', group: 'Thread and files' },
  { id: 'toggleSeen', keys: 'V', label: 'Mark the file seen, or not', group: 'Thread and files' },
  { id: 'toggleWholeFile', keys: 'W', label: 'Show the whole file, or only its changes', group: 'Thread and files' },

  { id: 'editTitle', keys: ['E', 'T'], label: 'Edit the PR’s title or the stack’s name', group: 'Edit' },
  { id: 'editDescription', keys: ['E', 'D'], label: 'Edit the PR’s description', group: 'Edit' },

  { id: 'openPr', keys: ['O', 'P'], label: 'Open PR in the browser', group: 'Open' },
  { id: 'openThread', keys: ['O', 'T'], label: 'Open thread in the browser', group: 'Open' },
  { id: 'openOnGitHub', keys: ['O', 'G'], label: 'Open PR on GitHub', group: 'Open' },
  { id: 'openInEditor', keys: ['O', 'E'], label: 'Open file in editor', group: 'Open' },
  {
    id: 'openWorktree',
    keys: ['O', 'W'],
    label: 'Open the folder the PR is checked out in, in the editor',
    group: 'Open',
  },

  { id: 'copyBranch', keys: ['C', 'B'], label: 'Copy branch name', group: 'Copy' },
  { id: 'copyCheckout', keys: ['C', 'C'], label: 'Copy checkout command', group: 'Copy' },
  { id: 'copyLocalCheckout', keys: ['C', 'O'], label: 'Copy local checkout command', group: 'Copy' },
  { id: 'copyPrLink', keys: ['C', 'L'], label: 'Copy link to PR', group: 'Copy' },
  { id: 'copyGitHubLink', keys: ['C', 'G'], label: 'Copy link to GitHub', group: 'Copy' },
  { id: 'copyPrId', keys: ['C', 'I'], label: 'Copy PR ID', group: 'Copy' },
  { id: 'copyTitle', keys: ['C', 'T'], label: 'Copy the title or the stack’s name', group: 'Copy' },
  {
    id: 'copyForAgent',
    keys: ['C', 'A'],
    label: 'Copy the code thread, the item on the Agent tab or the document’s comments for an agent',
    group: 'Copy',
  },

  { id: 'toggleSidebar', keys: 'Mod+B', label: 'Show or hide the sidebar', group: 'Layout' },
  { id: 'toggleRunPanel', keys: 'Mod+J', label: 'Show or hide the runs', group: 'Layout' },
  { id: 'toggleReplyPlacement', keys: 'Mod+\\', label: 'Move the reply section', group: 'Layout' },
  {
    id: 'toggleSplitPreview',
    keys: 'Mod+Shift+P',
    label: 'Show or hide the preview next to the editor',
    group: 'Layout',
  },
  { id: 'toggleDocumentMarks', keys: 'H', label: 'Hide or show comments and changes', group: 'Layout' },
  // The aliases cover what these keys type elsewhere. Unshifted, a German keyboard has
  // `+`. With Shift, a US keyboard types `+` and `_`, and a German one `*` and `_`.
  { id: 'zoomIn', keys: 'Mod+=', aliases: ['Mod++'], label: 'Zoom in', group: 'Layout' },
  { id: 'zoomOut', keys: 'Mod+-', label: 'Zoom out', group: 'Layout' },
  { id: 'zoomReset', keys: 'Mod+0', label: 'Reset zoom', group: 'Layout' },
  {
    id: 'contentTextLarger',
    keys: 'Mod+Shift+=',
    aliases: ['Mod+Shift++', 'Mod+Shift+*'],
    label: 'Make thread or document text larger',
    group: 'Layout',
  },
  {
    id: 'contentTextSmaller',
    keys: 'Mod+Shift+-',
    aliases: ['Mod+Shift+_'],
    label: 'Make thread or document text smaller',
    group: 'Layout',
  },

  { id: 'commandBar', keys: 'Mod+K', label: 'Open the command bar', group: 'App' },
  { id: 'find', keys: 'Mod+F', label: 'Find on the page', group: 'App' },
  { id: 'showShortcuts', keys: '?', label: 'Show keyboard shortcuts', group: 'App' },
  { id: 'openSettings', keys: 'Mod+,', label: 'Open settings', group: 'App' },
  // As in a browser: what's on screen, or with Shift, everything.
  { id: 'refreshPr', keys: 'Mod+R', label: 'Refresh this PR or stack', group: 'App' },
  // Also the native menu's, which has them first. These cover the browser build.
  { id: 'reload', keys: 'Mod+Shift+R', label: 'Reload everything', group: 'App' },
  { id: 'addRepo', keys: 'Mod+N', label: 'Add a repo', group: 'App' },
]

/** What the command bar offers at any time. Keys like `j` only make sense as keys. */
export const APP_COMMANDS: ShortcutId[] = [
  'goInbox',
  'goWaiting',
  'goActivity',
  'goDrafts',
  'goDocuments',
  'goActions',
  'goOverview',
  'goWorktrees',
  'filterAll',
  'filterMine',
  'filterReviewing',
  'toggleSelecting',
  'toggleRunPanel',
  'toggleReplyPlacement',
  'toggleSplitPreview',
  'toggleSidebar',
  'find',
  'addRepo',
  'reload',
  'openSettings',
  'showShortcuts',
  'zoomIn',
  'zoomOut',
  'zoomReset',
  'contentTextLarger',
  'contentTextSmaller',
]

/** What it offers with a PR open. */
export const PR_COMMANDS: ShortcutId[] = [
  'goMainThread',
  'goPrView',
  'goConversation',
  'goFiles',
  'goAgent',
  'goStack',
  'stackUp',
  'stackDown',
  'reviewComment',
  'reviewApprove',
  'reviewRequestChanges',
  'editTitle',
  'editDescription',
  'refreshPr',
  'openPr',
  'openOnGitHub',
  'openThread',
  'openInEditor',
  'openWorktree',
  'copyBranch',
  'copyCheckout',
  'copyLocalCheckout',
  'copyPrLink',
  'copyGitHubLink',
  'copyPrId',
  'copyTitle',
]

/** What the command bar offers on a stack page, worded for the stack. Their keys act on it there. */
export const STACK_COMMANDS: { id: ShortcutId; label: string }[] = [
  { id: 'editTitle', label: 'Rename the stack' },
  { id: 'copyTitle', label: 'Copy the stack’s name' },
  { id: 'copyCheckout', label: 'Copy checkout command' },
  { id: 'copyLocalCheckout', label: 'Copy local checkout command' },
  { id: 'refreshPr', label: 'Refresh the stack’s PRs' },
]

export type EditorShortcutId = 'send' | 'sendAlternative' | 'leaveEditor'

/** Handled by the editor itself, and listed so the reference is complete. */
export const EDITOR_SHORTCUTS: { id: EditorShortcutId; keys: ShortcutKeys; label: string }[] = [
  { id: 'send', keys: 'Mod+Enter', label: 'Send, or add to your review' },
  { id: 'sendAlternative', keys: 'Mod+Shift+Enter', label: 'The other way: after the next push, as a review, or now' },
  { id: 'leaveEditor', keys: 'Escape', label: 'Leave the editor' },
]

export function findShortcut(id: ShortcutId | EditorShortcutId): { label: string; keys: ShortcutKeys } {
  const { label, keys } = [...SHORTCUTS, ...EDITOR_SHORTCUTS].find(s => s.id === id)!
  return { label, keys: keys as ShortcutKeys }
}

export function shortcutKeys(id: ShortcutId | EditorShortcutId): ShortcutKeys {
  return findShortcut(id).keys
}
