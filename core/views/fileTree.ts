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
  /** Stays listed while seen files or files without comments are hidden, so marking it doesn't pull it away. */
  keepPath: string | null
  /** When set, only these files are listed. */
  onlyPaths: ReadonlySet<string> | null
}

export const dirOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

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
    if (file.path !== keepPath && onlyPaths && !onlyPaths.has(file.path)) continue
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
  const fileCount = children.reduce((count, node) => count + (node.kind === 'file' ? 1 : node.fileCount), 0)
  return { kind: 'folder', path, name, fileCount, children }
}

/** What's on screen, top to bottom: collapsed folders hide what's in them. */
export function treeRows(nodes: FileTreeNode[], isCollapsed: (path: string) => boolean, depth = 0): FileTreeRow[] {
  return nodes.flatMap(node =>
    node.kind === 'file' || isCollapsed(node.path)
      ? [{ node, depth }]
      : [{ node, depth }, ...treeRows(node.children, isCollapsed, depth + 1)],
  )
}

/** The files among the rows, in order, for moving through them with the keyboard. */
export function filesOf(rows: FileTreeRow[]): FileChange[] {
  return rows.flatMap(({ node }) => (node.kind === 'file' ? [node.file] : []))
}

export function seenProgress(files: FileChange[], seenOf: (file: FileChange) => SeenState) {
  return { seen: files.filter(file => seenOf(file) === 'seen').length, total: files.length }
}
