import { beforeEach, describe, expect, it, vi } from 'vitest'
import { clearHistory, historyOf } from './history'

const gitShowFiles = vi.hoisted(() => vi.fn())
vi.mock('~/platform/tauri', () => ({
  gitMissingCommits: async () => [],
  gitShowFiles,
}))

vi.mock('../usePreferences', async () => {
  const { ref } = await import('vue')
  return { usePreferences: () => ({ checkouts: ref({ 'o/r': '/code/r' }) }) }
})

const C = 'c'.repeat(40)

/** Answers each path with its name, read at the commit. */
const answerNames = async (_checkout: string, _commit: string, paths: string[]) => paths.map(path => `${path} text`)

describe('historyOf', () => {
  beforeEach(() => {
    clearHistory()
    gitShowFiles.mockReset()
    gitShowFiles.mockImplementation(answerNames)
  })

  it('reads files in one call and caches them', async () => {
    const history = historyOf('o/r')

    await history.fileTexts(C, ['a', 'b'])
    const second = await history.fileTexts(C, ['a', 'c'])

    expect(gitShowFiles.mock.calls).toEqual([
      ['/code/r', C, ['a', 'b']],
      ['/code/r', C, ['c']],
    ])
    expect([...second]).toEqual([
      ['a', 'a text'],
      ['c', 'c text'],
    ])
  })

  it('fileText reads through the batch', async () => {
    expect(await historyOf('o/r').fileText(C, 'a')).toBe('a text')
    expect(gitShowFiles).toHaveBeenCalledWith('/code/r', C, ['a'])
  })

  it("a file git couldn't read is asked again", async () => {
    gitShowFiles.mockResolvedValueOnce([null])
    const history = historyOf('o/r')

    expect((await history.fileTexts(C, ['a'])).get('a')).toBeNull()
    expect((await history.fileTexts(C, ['a'])).get('a')).toBe('a text')
    expect(gitShowFiles).toHaveBeenCalledTimes(2)
  })
})
