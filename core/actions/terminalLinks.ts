import type { EditorTarget } from '../domain/editor'
import { dirOf, nameOf } from '../views/fileTree'

/** A path in a terminal's text. `start` and `end` (exclusive) cover what's underlined, the line number included. */
export interface PathMatch {
  start: number
  end: number
  /** As written, with `~/` kept, or the decoded path of a `file://` link. */
  path: string
  line: number | null
}

/** Runs of text between the characters that wrap paths in prose and in agents' output. */
const TOKEN = /[^\s'"`()[\]{}<>,]+/g
const TRAILING_PUNCTUATION = /[.:;!?]+$/
/** `:42` or `:42:7`. The column is dropped, as editors are opened at a line. */
const LINE_SUFFIX = /:(\d+)(?::\d+)?$/
const EXTENSION = /\.[A-Za-z0-9]{1,10}$/

/**
 * What looks like a path. Plenty of it isn't one, like `e.g`, so the caller keeps only the files that exist.
 * Paths with spaces or brackets aren't found.
 */
export function findPaths(text: string): PathMatch[] {
  const matches: PathMatch[] = []

  for (const token of text.matchAll(TOKEN)) {
    const written = token[0].replace(TRAILING_PUNCTUATION, '')
    const match = pathIn(written)
    if (match) matches.push({ ...match, start: token.index, end: token.index + written.length })
  }

  return matches
}

function pathIn(written: string): Pick<PathMatch, 'path' | 'line'> | null {
  if (written.includes('://')) {
    const path = fileUrlPath(written)
    return path ? { path, line: null } : null
  }

  const suffix = LINE_SUFFIX.exec(written)
  const path = suffix ? written.slice(0, suffix.index) : written
  if (!path.includes('/') && !EXTENSION.test(path)) return null

  return { path, line: suffix ? Number(suffix[1]) : null }
}

/** The decoded path of a `file://` link, or null for any other. */
export function fileUrlPath(url: string): string | null {
  if (!url.startsWith('file://')) return null

  try {
    return decodeURIComponent(new URL(url).pathname)
  } catch {
    return null
  }
}

/** The absolute path, or null for a relative one when there's no folder it's relative to. */
export function resolvePath(path: string, folder: string | null, home: string): string | null {
  if (path.startsWith('/')) return path
  if (path.startsWith('~/')) return normalized(`${home}${path.slice(1)}`)
  if (folder === null) return null

  return normalized(`${folder}/${path}`)
}

/** Without `.`, `..` and doubled slashes. */
function normalized(absolute: string): string {
  const parts: string[] = []
  for (const part of absolute.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return `/${parts.join('/')}`
}

/** In the run's folder, so the editor opens that project, when the file is inside it; otherwise in the file's own folder. */
export function editorTargetFor(path: string, line: number | null, folder: string | null): EditorTarget {
  const root = folder?.replace(/\/+$/, '')
  if (root && path.startsWith(`${root}/`)) return { folder: root, file: path.slice(root.length + 1), line }

  return { folder: dirOf(path), file: nameOf(path), line }
}
