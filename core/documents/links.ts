import { dirOf } from '../views/fileTree'
import { isMarkdownPath } from './documents'

/**
 * Heading ids carry a prefix because DOMPurify drops ids that clash with DOM
 * properties (`images`, `links`, ...).
 */
export const HEADING_ID_PREFIX = 'doc-'

export type DocumentLink =
  | { kind: 'web' }
  | { kind: 'anchor'; id: string }
  | { kind: 'document'; path: string }
  | { kind: 'local'; path: string }
  | { kind: 'none' }

// A scheme (http:, data:, blob:, ...) or a protocol-relative `//host` is not a file path.
const REMOTE_SOURCE = /^[a-z][a-z0-9+.-]*:|^\/\//i
// Only web links: anyone can write a `vscode:` link into a file on disk.
const WEB_LINK = /^https?:/i

/** Joins a relative path onto a folder, resolving `.` and `..` segments. */
function resolvePath(folder: string, relative: string): string {
  const segments = relative.startsWith('/') ? [] : folder.split('/')

  for (const part of relative.split('/')) {
    if (part === '..') segments.pop()
    else if (part !== '.') segments.push(part)
  }

  return segments.join('/').replace(/^\/*/, '/')
}

/** A malformed escape (`%zz`) is kept as written instead of failing the whole document. */
function decode(text: string): string {
  try {
    return decodeURI(text)
  } catch {
    return text
  }
}

/** The absolute path a document's relative source points at, or null when it isn't a file path. */
export function localPath(source: string, documentPath: string): string | null {
  if (REMOTE_SOURCE.test(source)) return null

  return resolvePath(dirOf(documentPath), decode(source.replace(/[?#].*$/, '')))
}

/**
 * Says what a link in a document should do. Only web links and files are
 * followed: other schemes (`javascript:`, `file:`, ...) do nothing.
 */
export function documentLink(href: string, documentPath: string): DocumentLink {
  if (WEB_LINK.test(href)) return { kind: 'web' }
  if (href.startsWith('#')) return { kind: 'anchor', id: HEADING_ID_PREFIX + decode(href.slice(1)) }

  const path = localPath(href, documentPath)
  if (path === null) return { kind: 'none' }

  return isMarkdownPath(path) ? { kind: 'document', path } : { kind: 'local', path }
}
