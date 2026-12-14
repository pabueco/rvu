import type { RoleFilter } from './roleFilter'

export type FolderView = 'flat' | 'grouped'

/** What a folder's list holds, which decides what draws it. */
type FolderList = 'threads' | 'drafts' | 'runs' | 'documents'

interface FolderDefinition {
  id: string
  label: string
  icon: string
  /** A `ShortcutId`, which is the app's, so it's checked where it's used. */
  shortcut: string
  defaultView: FolderView
  /** Whether it has the All, Mine and Reviewing filter. A short list doesn't need one. */
  filterable: boolean
  /** Whether its header has the view menu, for grouping and sorting. */
  viewOptions: boolean
  list: FolderList
}

/** The sidebar's folders, in order. */
export const FOLDERS = [
  {
    id: 'inbox',
    label: 'Inbox',
    icon: 'i-lucide-inbox',
    shortcut: 'goInbox',
    defaultView: 'flat',
    filterable: true,
    viewOptions: true,
    list: 'threads',
  },
  {
    id: 'waiting',
    label: 'Waiting',
    icon: 'i-lucide-clock',
    shortcut: 'goWaiting',
    defaultView: 'flat',
    filterable: true,
    viewOptions: true,
    list: 'threads',
  },
  {
    id: 'drafts',
    label: 'Drafts',
    icon: 'i-lucide-file-pen-line',
    shortcut: 'goDrafts',
    defaultView: 'grouped',
    filterable: false,
    viewOptions: true,
    list: 'drafts',
  },
  {
    id: 'documents',
    label: 'Documents',
    icon: 'i-lucide-file-text',
    shortcut: 'goDocuments',
    defaultView: 'flat',
    filterable: false,
    viewOptions: false,
    list: 'documents',
  },
  {
    id: 'actions',
    label: 'Actions',
    icon: 'i-lucide-square-terminal',
    shortcut: 'goActions',
    defaultView: 'flat',
    filterable: true,
    viewOptions: true,
    list: 'runs',
  },
] as const satisfies readonly FolderDefinition[]

export type Folder = (typeof FOLDERS)[number]
export type FolderId = Folder['id']
export type FilterableFolder = Extract<Folder, { filterable: true }>['id']
export type ThreadFolder = Extract<Folder, { list: 'threads' }>['id']

export const isFolderId = (id: string): id is FolderId => FOLDERS.some(folder => folder.id === id)

export const folderById = (id: FolderId): Folder => FOLDERS.find(folder => folder.id === id)!

export const isFilterable = (id: FolderId): id is FilterableFolder => folderById(id).filterable

export const isThreadFolder = (id: FolderId): id is ThreadFolder => folderById(id).list === 'threads'

export const DEFAULT_FOLDER_VIEWS = Object.fromEntries(
  FOLDERS.map(folder => [folder.id, folder.defaultView]),
) as Record<FolderId, FolderView>

const EMPTY_MESSAGES: Record<FilterableFolder, Record<RoleFilter, string>> = {
  inbox: {
    all: 'Nothing needs you right now.',
    mine: 'Nothing on your PRs needs you right now.',
    reviewing: 'Nothing you’re reviewing needs you right now.',
  },
  waiting: {
    all: 'You aren’t waiting on anyone.',
    mine: 'You aren’t waiting on anyone on your PRs.',
    reviewing: 'You aren’t waiting on anyone on PRs you’re reviewing.',
  },
  actions: {
    all: 'No runs yet. Run an action from a PR’s header.',
    mine: 'No runs on your PRs.',
    reviewing: 'No runs on PRs you’re reviewing.',
  },
}

export const folderEmptyMessage = (folder: FilterableFolder, filter: RoleFilter) => EMPTY_MESSAGES[folder][filter]
