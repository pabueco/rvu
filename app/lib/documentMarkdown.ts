import { dirOf } from '@core/views/fileTree'
import type { Element, Root, RootContent } from 'hast'
import rehypeSlug from 'rehype-slug'
import rehypeStringify from 'rehype-stringify'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'

/**
 * Heading ids carry a prefix because DOMPurify drops ids that clash with DOM
 * properties (`images`, `links`, ...).
 */
export const HEADING_ID_PREFIX = 'doc-'

export interface DocumentHeading {
  depth: 2 | 3
  text: string
  id: string
}

export interface RenderedDocument {
  html: string
  headings: DocumentHeading[]
}

// A scheme (http:, data:, blob:, ...) or a protocol-relative `//host` is not a file path.
const REMOTE_SOURCE = /^[a-z][a-z0-9+.-]*:|^\/\//i
const HEADING_DEPTHS: Record<string, 2 | 3 | undefined> = { h2: 2, h3: 3 }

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
function decodeFilePath(path: string): string {
  try {
    return decodeURI(path)
  } catch {
    return path
  }
}

function plainText(node: RootContent | Root): string {
  if (node.type === 'text') return node.value
  return 'children' in node ? node.children.map(plainText).join('') : ''
}

/**
 * Collects the h2/h3 headings and points local images at `data-local-src`,
 * since their bytes are loaded separately from the webview's own origin.
 */
function readDocument(folder: string, headings: DocumentHeading[]) {
  const visit = (node: Root | RootContent) => {
    if (node.type === 'element') {
      collectHeading(node, headings)
      moveLocalImage(node, folder)
    }

    if ('children' in node) node.children.forEach(visit)
  }

  return (tree: Root) => visit(tree)
}

function collectHeading(element: Element, headings: DocumentHeading[]) {
  const depth = HEADING_DEPTHS[element.tagName]
  if (!depth || typeof element.properties.id !== 'string') return

  headings.push({ depth, text: plainText(element), id: element.properties.id })
}

function moveLocalImage(element: Element, folder: string) {
  const source = element.properties.src
  if (element.tagName !== 'img' || typeof source !== 'string' || REMOTE_SOURCE.test(source)) return

  element.properties['dataLocalSrc'] = resolvePath(folder, decodeFilePath(source.replace(/[?#].*$/, '')))
  delete element.properties.src
}

export function renderDocument(text: string, path: string): RenderedDocument {
  const headings: DocumentHeading[] = []

  const html = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype)
    .use(rehypeSlug, { prefix: HEADING_ID_PREFIX })
    .use(() => readDocument(dirOf(path), headings))
    .use(rehypeStringify)
    .processSync(text)
    .toString()

  return { html, headings }
}
