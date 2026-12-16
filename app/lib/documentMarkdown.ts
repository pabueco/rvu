import { HEADING_ID_PREFIX, localPath } from '@core/documents/links'
import type { SourceRange } from '@core/documents/sourceText'
import { nameOf } from '@core/views/fileTree'
import type { Element, Root, RootContent } from 'hast'
import rehypeSlug from 'rehype-slug'
import rehypeStringify from 'rehype-stringify'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { annotateDocument, rangeOf, type DocumentMarks, type ShownChanges } from './documentAnnotations'

export interface DocumentHeading {
  depth: 2 | 3
  text: string
  id: string
}

export interface RenderedDocument {
  html: string
  /**
   * The text's leading `#` heading, which the reader shows above the text instead of
   * in it, else the file name. The Documents list shows it too.
   */
  title: string
  headings: DocumentHeading[]
  changes: ShownChanges
}

const HEADING_DEPTHS: Record<string, 2 | 3 | undefined> = { h2: 2, h3: 3 }

function plainText(node: RootContent | Root): string {
  if (node.type === 'text') return node.value
  return 'children' in node ? node.children.map(plainText).join('') : ''
}

/**
 * Collects the h2/h3 headings and points local images at `data-local-src`,
 * since their bytes are loaded separately from the webview's own origin.
 */
function readDocument(tree: Root, documentPath: string, headings: DocumentHeading[]) {
  const visit = (node: Root | RootContent) => {
    if (node.type === 'element') {
      collectHeading(node, headings)
      moveLocalImage(node, documentPath)
    }

    if ('children' in node) node.children.forEach(visit)
  }

  visit(tree)
}

/** Takes the leading h1 out of the tree. */
function takeTitle(tree: Root): Element | null {
  const first = tree.children.find((node): node is Element => node.type === 'element')
  if (first?.tagName !== 'h1') return null

  tree.children = tree.children.filter(node => node !== first)
  return first
}

function collectHeading(element: Element, headings: DocumentHeading[]) {
  const depth = HEADING_DEPTHS[element.tagName]
  if (!depth || typeof element.properties.id !== 'string') return

  headings.push({ depth, text: plainText(element), id: element.properties.id })
}

function moveLocalImage(element: Element, documentPath: string) {
  const source = element.properties.src
  if (element.tagName !== 'img' || typeof source !== 'string') return

  const path = localPath(source, documentPath)
  if (path === null) return

  element.properties['dataLocalSrc'] = path
  delete element.properties.src
}

/** The reader shows the title above the text, where nothing is marked, so it counts for the part before the first heading. */
function withTitleChange(shown: ShownChanges, title: Element, changes: SourceRange[]): ShownChanges {
  const range = rangeOf(title)
  const isChanged = range !== null && changes.some(({ start, end }) => start <= range.end && end >= range.start)
  return isChanged ? { ...shown, sections: [...new Set([null, ...shown.sections])] } : shown
}

export function renderDocument(text: string, path: string, marks: DocumentMarks = {}): RenderedDocument {
  const processor = unified()
    .use(remarkParse)
    // Front matter is the file's metadata: otherwise it renders as a rule and a heading.
    .use(remarkFrontmatter)
    .use(remarkGfm)
    .use(remarkRehype)
    .use(rehypeSlug, { prefix: HEADING_ID_PREFIX })
    .use(rehypeStringify)

  const tree = processor.runSync(processor.parse(text))
  const title = takeTitle(tree)
  const headings: DocumentHeading[] = []
  readDocument(tree, path, headings)
  // Last, so a comment without places goes above the first block that's left.
  const shown = annotateDocument(tree, text, marks)

  return {
    html: processor.stringify(tree),
    title: (title && plainText(title)) || nameOf(path),
    headings,
    changes: title ? withTitleChange(shown, title, marks.changes ?? []) : shown,
  }
}
