import type { DropdownMenuItem } from '@nuxt/ui'
import type { PendingReviewComment } from '@core/domain/types'

const fileLabel = (comment: PendingReviewComment) =>
  `${comment.path.split('/').pop()}${comment.line ? `:${comment.line}` : ''}`

/** One menu item per comment in the viewer's pending review: its file and line, then its first line. */
export function pendingCommentItems(
  comments: readonly PendingReviewComment[],
  open: (comment: PendingReviewComment) => void,
): DropdownMenuItem[] {
  return comments.map(comment => ({
    label: fileLabel(comment),
    description: comment.body.trim().split('\n')[0],
    icon: 'i-lucide-message-square',
    onSelect: () => open(comment),
  }))
}
