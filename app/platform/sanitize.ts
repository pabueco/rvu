import DOMPurify from 'dompurify'

/**
 * PR comments are written by other people and shown next to the app's IPC
 * bridge. GitHub sanitizes them already, but that's GitHub's promise rather
 * than one this app can check, so they go through here regardless.
 */
export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    ADD_TAGS: ['g-emoji'],
    ADD_ATTR: ['alias', 'fallback-src'],
    FORBID_TAGS: ['style', 'form', 'iframe', 'object', 'embed', 'base', 'link', 'meta'],
    FORBID_ATTR: ['style', 'srcset', 'ping', 'formaction'],
  })
}
