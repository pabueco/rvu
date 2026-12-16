export type AttachmentKind = 'image' | 'video'

export interface AttachmentFile {
  name: string
  contentType: string
  bytes: Uint8Array
}

export interface AttachmentInfo {
  kind: AttachmentKind
  contentType: string
  /** The name to upload under, since GitHub refuses an extension that doesn't match the type. */
  name: string
}

const TYPES: { ext: string; contentType: string; kind: AttachmentKind }[] = [
  { ext: 'png', contentType: 'image/png', kind: 'image' },
  { ext: 'jpg', contentType: 'image/jpeg', kind: 'image' },
  { ext: 'jpeg', contentType: 'image/jpeg', kind: 'image' },
  { ext: 'gif', contentType: 'image/gif', kind: 'image' },
  { ext: 'webp', contentType: 'image/webp', kind: 'image' },
  { ext: 'svg', contentType: 'image/svg+xml', kind: 'image' },
  { ext: 'mp4', contentType: 'video/mp4', kind: 'video' },
  { ext: 'mov', contentType: 'video/quicktime', kind: 'video' },
  { ext: 'webm', contentType: 'video/webm', kind: 'video' },
]

const MB = 1024 * 1024
const MAX_BYTES: Record<AttachmentKind, number> = { image: 10 * MB, video: 100 * MB }

const PLACEHOLDER_SCHEME = 'rvu-upload'
// The alt text can hold escaped brackets, from the file's name.
const PLACEHOLDER = new RegExp(`!\\[(?:\\\\.|[^\\]\\\\])*\\]\\(${PLACEHOLDER_SCHEME}:[\\w-]+\\)`, 'g')

export const UPLOAD_PENDING_MESSAGE = 'An upload hasn’t finished. Wait for it, or delete its placeholder from the text.'

/**
 * What a file uploads as, or null if GitHub won't take it. The browser's type wins,
 * with the extension for when the browser doesn't know.
 */
export function classifyAttachment(name: string, type: string): AttachmentInfo | null {
  const dot = name.lastIndexOf('.')
  const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  const stem = (dot > 0 ? name.slice(0, dot) : name) || 'attachment'
  const declared = type.split(';')[0]!.trim().toLowerCase()

  const known =
    declared && declared !== 'application/octet-stream'
      ? TYPES.find(t => t.contentType === declared)
      : TYPES.find(t => t.ext === ext)
  if (!known) return null

  const sameType = TYPES.find(t => t.ext === ext && t.contentType === known.contentType)
  return { kind: known.kind, contentType: known.contentType, name: `${stem}.${sameType?.ext ?? known.ext}` }
}

/** Why a file is the wrong size, or null if it's fine. */
export function attachmentSizeError(name: string, kind: AttachmentKind, size: number): string | null {
  if (size === 0) return `${name} is empty.`
  const max = MAX_BYTES[kind]
  return size > max
    ? `${name} is too large. ${kind === 'image' ? 'Images' : 'Videos'} can be up to ${max / MB} MB.`
    : null
}

const escapeAlt = (text: string) => text.replace(/\s+/g, ' ').replace(/[\\[\]]/g, '\\$&')

/** A video only plays as a bare URL in its own paragraph. */
export function attachmentMarkdown(kind: AttachmentKind, name: string, url: string): string {
  return kind === 'video' ? url : `![${escapeAlt(name)}](${url})`
}

/** In angle brackets, as rvu's data folder has a space in its path. */
export const localImageMarkdown = (name: string, path: string) => `![${escapeAlt(name)}](<${path}>)`

const LOCAL_IMAGE = /\]\(<([^>\n]+)>\)/g

/** The files of the images a comment links to in its document's folder. */
export function commentImageNames(body: string, documentId: string): string[] {
  return [...body.matchAll(LOCAL_IMAGE)]
    .map(match => match[1]!.split('/').slice(-3))
    .filter(([root, folder]) => root === 'documents' && folder === documentId)
    .map(([, , name]) => name!)
}

export function uploadPlaceholder(name: string, id: string): string {
  return `![Uploading ${escapeAlt(name)}…](${PLACEHOLDER_SCHEME}:${id})`
}

/** Works from the text alone, so it also finds one a restart left in a saved draft. */
export function hasUploadPlaceholder(body: string): boolean {
  return body.search(PLACEHOLDER) !== -1
}

export function withoutUploadPlaceholders(body: string): string {
  return body
    .replace(PLACEHOLDER, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** `text` with the line breaks that put it in its own paragraph, and where it ends. */
export function blockAt(before: string, after: string, text: string): { insert: string; end: number } {
  const prefix = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const suffix = !after || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n'
  return { insert: prefix + text + suffix, end: prefix.length + text.length }
}

/**
 * The edit that swaps a placeholder for its result, or null if it's been deleted.
 * With nothing to put there, the blank lines that set it apart go too.
 */
export function placeholderEdit(
  body: string,
  placeholder: string,
  insert: string,
): { from: number; to: number; insert: string } | null {
  let from = body.indexOf(placeholder)
  if (from === -1) return null
  let to = from + placeholder.length
  if (!insert) {
    const before = body.slice(0, from).match(/\n+$/)?.[0].length ?? 0
    if (before) from -= before
    else to += body.slice(to).match(/^\n+/)?.[0].length ?? 0
  }
  return { from, to, insert }
}

/** The text with a placeholder swapped for its result, or null if it's been deleted. */
export function replacePlaceholder(body: string, placeholder: string, insert: string): string | null {
  const edit = placeholderEdit(body, placeholder, insert)
  return edit && body.slice(0, edit.from) + edit.insert + body.slice(edit.to)
}
