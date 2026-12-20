import type { SeenState } from '../domain/fileSeen'
import type { FileChange } from '../domain/prFiles'

export type FileTreeNode =
  | {
      kind: 'folder'
      /** The whole path, which also names it for collapsing. */
      path: string
      /** Folders that hold nothing but one folder are shown as one, so this can be `a/b/c`. */
      name: string
      /** Every file underneath, however deep. */
      fileCount: number
      children: FileTreeNode[]
    }
  /** The files that didn't change since the starting point, folded together after the ones that did. */
  | { kind: 'unchanged'; fileCount: number; children: FileTreeNode[] }
  | { kind: 'file'; file: FileChange }

export interface FileTreeRow {
  node: FileTreeNode
  depth: number
}

export interface FileTreeOptions {
  /** Matched against the whole path, ignoring case. */
  filter: string
  hideSeen: boolean
  seenOf: (file: FileChange) => SeenState
  /** Stays listed while seen files are hidden, so marking it doesn't pull it away. */
  keepPath: string | null
  /** When set, only these files are listed. */
  onlyPaths: ReadonlySet<string> | null
}

export const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** The absolute path `path` points at from `folder`, without `.`, `..` and doubled slashes. */
export function joinPath(folder: string, path: string): string {
  const joined = path.startsWith('/') ? path : `${folder}/${path}`
  const parts: string[] = []

  for (const part of joined.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }

  return `/${parts.join('/')}`
}

interface Dir {
  dirs: Map<string, Dir>
  files: FileChange[]
}

/** Folders first, then files, each in name order, as in a file explorer. */
export function fileTree(
  files: FileChange[],
  { filter, hideSeen, seenOf, keepPath, onlyPaths }: FileTreeOptions,
): FileTreeNode[] {
  const query = filter.trim().toLowerCase()
  const root: Dir = { dirs: new Map(), files: [] }
  for (const file of files) {
    if (query && !file.path.toLowerCase().includes(query)) continue
    if (file.path !== keepPath && hideSeen && seenOf(file) === 'seen') continue
    if (onlyPaths && !onlyPaths.has(file.path)) continue
    let dir = root
    for (const part of file.path.split('/').slice(0, -1)) {
      let next = dir.dirs.get(part)
      if (!next) dir.dirs.set(part, (next = { dirs: new Map(), files: [] }))
      dir = next
    }
    dir.files.push(file)
  }
  return nodesOf(root, '')
}

/** Files changed since the starting point, then the others in one group after them (spec §6). Without `since`, the plain tree. */
export function sinceTree(
  files: FileChange[],
  options: FileTreeOptions,
  changedSince: ReadonlySet<string> | null,
): FileTreeNode[] {
  if (!changedSince) return fileTree(files, options)

  const changed = fileTree(
    files.filter(file => changedSince.has(file.path)),
    options,
  )
  const unchanged = fileTree(
    files.filter(file => !changedSince.has(file.path)),
    options,
  )
  const fileCount = countFiles(unchanged)
  if (fileCount === 0) return changed

  return [...changed, { kind: 'unchanged', fileCount, children: inGroup(unchanged) }]
}

/** The same folders can be in both halves, so the group's get their own paths, which name them for collapsing. */
function inGroup(nodes: FileTreeNode[]): FileTreeNode[] {
  return nodes.map(node =>
    node.kind === 'folder' ? { ...node, path: `unchanged:${node.path}`, children: inGroup(node.children) } : node,
  )
}

const countFiles = (nodes: FileTreeNode[]) =>
  nodes.reduce((count, node) => count + (node.kind === 'file' ? 1 : node.fileCount), 0)

function nodesOf(dir: Dir, parent: string): FileTreeNode[] {
  const folders = [...dir.dirs]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, sub]) => folderNode(parent ? `${parent}/${name}` : name, name, sub))
  const files = [...dir.files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((file): FileTreeNode => ({ kind: 'file', file }))
  return [...folders, ...files]
}

function folderNode(path: string, name: string, dir: Dir): FileTreeNode {
  while (!dir.files.length && dir.dirs.size === 1) {
    const [childName, child] = [...dir.dirs][0]!
    path = `${path}/${childName}`
    name = `${name}/${childName}`
    dir = child
  }
  const children = nodesOf(dir, path)
  return { kind: 'folder', path, name, fileCount: countFiles(children), children }
}

/** What's on screen, top to bottom: collapsed folders hide what's in them. */
export function treeRows(
  nodes: FileTreeNode[],
  isCollapsed: (node: Exclude<FileTreeNode, { kind: 'file' }>) => boolean,
  depth = 0,
): FileTreeRow[] {
  return nodes.flatMap(node =>
    node.kind === 'file' || isCollapsed(node)
      ? [{ node, depth }]
      : [{ node, depth }, ...treeRows(node.children, isCollapsed, depth + 1)],
  )
}

/** The files among the rows, in order, for moving through them with the keyboard. */
export function filesOf(rows: FileTreeRow[]): FileChange[] {
  return rows.flatMap(({ node }) => (node.kind === 'file' ? [node.file] : []))
}

/**
 * The PR's files among the paths changed since a starting point, which the Files tab counts. A compare also names
 * files the PR has since stopped changing, which its list leaves out.
 */
export const changedFiles = (files: FileChange[], changed: ReadonlySet<string>) =>
  files.filter(file => changed.has(file.path))

export function seenProgress(files: FileChange[], seenOf: (file: FileChange) => SeenState) {
  return { seen: files.filter(file => seenOf(file) === 'seen').length, total: files.length }
}
