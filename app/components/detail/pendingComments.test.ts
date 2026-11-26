import { describe, expect, it, vi } from 'vitest'
import type { PendingReviewComment } from '@core/domain/types'
import { pendingCommentItems } from './pendingComments'

const comment = (fields: Partial<PendingReviewComment>) =>
  ({ path: 'src/a.ts', body: 'Hi', ...fields }) as PendingReviewComment

describe('pendingCommentItems', () => {
  it('labels a comment with its file name and line', () => {
    const [item] = pendingCommentItems([comment({ line: 12 })], () => {})
    expect(item).toMatchObject({ label: 'a.ts:12', icon: 'i-lucide-message-square' })
  })

  it('labels a comment without a line with the file name alone', () => {
    const [item] = pendingCommentItems([comment({ line: undefined })], () => {})
    expect(item).toMatchObject({ label: 'a.ts' })
  })

  it('describes it by the first line of its body', () => {
    const [item] = pendingCommentItems([comment({ body: '\n First\nSecond' })], () => {})
    expect(item).toMatchObject({ description: 'First' })
  })

  it('opens the comment when selected', () => {
    const open = vi.fn()
    const target = comment({})
    const [item] = pendingCommentItems([target], open)
    ;(item as { onSelect: () => void }).onSelect()
    expect(open).toHaveBeenCalledWith(target)
  })
})
