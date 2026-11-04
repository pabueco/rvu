import { describe, expect, it } from 'vitest'
import { parseBranchSummary } from './branchSummary'

describe('parseBranchSummary', () => {
  it('takes created from the oldest commit\'s author, and updated from the newest commit\'s committer', () => {
    const log = '2026-03-01T00:00:00Z\t2026-03-09T00:00:00Z\n2026-01-01T00:00:00Z\t2026-02-01T00:00:00Z\n'
    const { createdAt, updatedAt } = parseBranchSummary({ log, shortstat: '' })
    expect(createdAt).toBe('2026-01-01T00:00:00Z')
    expect(updatedAt).toBe('2026-03-09T00:00:00Z')
  })

  it.each([
    [' 3 files changed, 10 insertions(+), 2 deletions(-)\n', { changedFiles: 3, additions: 10, deletions: 2 }],
    [' 1 file changed, 1 insertion(+), 1 deletion(-)\n', { changedFiles: 1, additions: 1, deletions: 1 }],
    [' 2 files changed, 5 insertions(+)\n', { changedFiles: 2, additions: 5, deletions: 0 }],
    [' 2 files changed, 7 deletions(-)\n', { changedFiles: 2, additions: 0, deletions: 7 }],
    [' 1 file changed, 0 insertions(+), 0 deletions(-)\n', { changedFiles: 1, additions: 0, deletions: 0 }],
  ])('reads the diff size from %j', (shortstat, stats) => {
    expect(parseBranchSummary({ log: '', shortstat }).stats).toEqual(stats)
  })

  it('has no size for a branch with no changes', () => {
    expect(parseBranchSummary({ log: '', shortstat: '' }).stats).toBeNull()
  })

  it('has no dates for a branch with no commits of its own', () => {
    expect(parseBranchSummary({ log: '', shortstat: '' })).toMatchObject({ createdAt: null, updatedAt: null })
  })

  it.each([[null], [undefined]])('has no details for %s', (raw) => {
    expect(parseBranchSummary(raw)).toEqual({ createdAt: null, updatedAt: null, stats: null })
  })
})
