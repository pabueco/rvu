import type { AttachmentFile } from '@core/compose/attachments'
import { Marked, type MarkedExtension, type Tokens } from 'marked'

const BASE64_CHUNK = 0x8000

// Keyed by the URL the upload returned, which is what the markdown links to.
const uploadedImages = new Map<string, string>()

// Not `Uint8Array.toBase64`: the webview may predate it.
function toBase64(bytes: Uint8Array): string {
  let binary = ''

  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK))
  }

  return btoa(binary)
}

/** As GitHub renders comments. */
const COMMENT_OPTIONS: MarkedExtension = { gfm: true, breaks: true }

const marked = new Marked({
  ...COMMENT_OPTIONS,
  walkTokens(token) {
    if (token.type !== 'image') return

    // `marked` types every token as generic, so the type check above doesn't narrow.
    const image = token as Tokens.Image

    image.href = uploadedImages.get(image.href) ?? image.href
  },
})

/** Keeps an uploaded image's file, so a stand-in can show it before GitHub's copy arrives. Other kinds are ignored. */
export function rememberUpload(url: string, file: AttachmentFile): void {
  if (!file.contentType.startsWith('image/')) return

  uploadedImages.set(url, `data:${file.contentType};base64,${toBase64(file.bytes)}`)
}

/** Markdown rendered here, close enough to GitHub's for the moment until GitHub's arrives. Not sanitized: `MarkdownBody` does that. */
export function renderLocally(markdown: string): string {
  return marked.parse(markdown, { async: false })
}

const escapeAttribute = (text: string) => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

const documentMarked = new Marked({
  ...COMMENT_OPTIONS,
  renderer: {
    /** A path on disk, which the webview can't load: `MarkdownBody` does, when it's told to show local images. */
    image({ href, text }) {
      if (!href.startsWith('/')) return false
      return `<img data-local-src="${escapeAttribute(href)}" alt="${escapeAttribute(text)}">`
    },
  },
})

/** A comment on a document, which never goes to GitHub. Its images are in rvu's data folder. Not sanitized either. */
export function renderDocumentComment(markdown: string): string {
  return documentMarked.parse(markdown, { async: false })
}
