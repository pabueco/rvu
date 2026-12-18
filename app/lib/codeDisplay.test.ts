import { processFile } from '@pierre/diffs'
import { describe, expect, it } from 'vitest'
import { filePatch } from '@core/domain/prFiles'
import {
  codeThemes,
  commentLayoutFor,
  DEFAULT_CODE_DISPLAY,
  diffOptions,
  diffStyleFor,
  ligaturesOn,
  shouldLoadUpFront,
  SPLIT_MIN_WIDTH,
  storedCodeDisplay,
  withLigatures,
} from './codeDisplay'

describe('commentLayoutFor', () => {
  it('keeps inline at any width', () => {
    expect(commentLayoutFor('inline', 3000, 380)).toEqual({ placement: 'inline' })
  })

  it('gives the column the width asked for while there is room', () => {
    expect(commentLayoutFor('auto', 2000, 380)).toEqual({ placement: 'beside', column: 380 })
  })

  it('narrows the column before giving up on putting it beside the code', () => {
    expect(commentLayoutFor('auto', 1000, 600)).toEqual({ placement: 'beside', column: 416 })
    expect(commentLayoutFor('auto', 884, 380)).toEqual({ placement: 'beside', column: 300 })
    expect(commentLayoutFor('auto', 883, 380)).toEqual({ placement: 'inline' })
  })

  it('takes another gap and least width beside the column', () => {
    const room = { gap: 40, minWidth: 460 }

    expect(commentLayoutFor('auto', 1000, 600, room)).toEqual({ placement: 'beside', column: 500 })
    expect(commentLayoutFor('auto', 799, 300, room)).toEqual({ placement: 'inline' })
  })

  it('keeps beside at any width, at no less than the narrowest column', () => {
    expect(commentLayoutFor('beside', 500, 380)).toEqual({ placement: 'beside', column: 300 })
  })
})

describe('storedCodeDisplay', () => {
  it('fills settings saved before they existed with their defaults', () => {
    expect(storedCodeDisplay({ wrap: false })).toEqual({ ...DEFAULT_CODE_DISPLAY, wrap: false })
    expect(storedCodeDisplay(null).comments).toBe('auto')
  })
})

describe('diffStyleFor', () => {
  it('splits on auto only when there is room', () => {
    expect(diffStyleFor('auto', SPLIT_MIN_WIDTH)).toBe('split')
    expect(diffStyleFor('auto', SPLIT_MIN_WIDTH - 1)).toBe('unified')
  })

  it('keeps a fixed layout at any width', () => {
    expect(diffStyleFor('split', 100)).toBe('split')
    expect(diffStyleFor('stacked', 5000)).toBe('unified')
  })
})

describe('diffOptions', () => {
  it('maps the settings', () => {
    const options = diffOptions(
      { ...DEFAULT_CODE_DISPLAY, wrap: false, backgrounds: false, lineNumbers: false },
      'split',
      'dark',
      true,
    )
    expect(options).toMatchObject({
      diffStyle: 'split',
      themeType: 'dark',
      diffIndicators: 'bars',
      lineDiffType: 'word-alt',
      overflow: 'scroll',
      disableBackground: true,
      disableLineNumbers: true,
      hunkSeparators: 'line-info',
      expansionLineCount: 20,
    })
  })

  it('offers to show hidden lines only where they can be loaded', () => {
    expect(diffOptions(DEFAULT_CODE_DISPLAY, 'unified', 'light', false).hunkSeparators).toBe('simple')
  })
})

describe('code themes', () => {
  it('default to the soft Pierre pair on the app background', () => {
    expect(DEFAULT_CODE_DISPLAY).toMatchObject({
      lightTheme: 'pierre-light-soft',
      darkTheme: 'pierre-dark-soft',
      themeBackground: false,
    })
  })

  it('list every theme Pierre ships, split by light and dark', () => {
    expect(codeThemes('light')).toHaveLength(26)
    expect(codeThemes('dark')).toHaveLength(49)
    expect(codeThemes('light')).toContainEqual({ name: 'pierre-light-soft', label: 'Pierre Light Soft' })
    expect(codeThemes('dark').map(t => t.name)).not.toContain('solarized-light')
  })

  it('give every theme a label, even without a display name', () => {
    expect(codeThemes('light').every(t => t.label.trim())).toBe(true)
    expect(codeThemes('light')).toContainEqual({ name: 'github-light-default', label: 'Github Light Default' })
  })

  it('pass the chosen pair to the renderer', () => {
    const display = { ...DEFAULT_CODE_DISPLAY, lightTheme: 'min-light', darkTheme: 'nord' }
    expect(diffOptions(display, 'split', 'dark', true).theme).toEqual({ light: 'min-light', dark: 'nord' })
  })

  it('fall back to the default for a theme that is missing or of the wrong kind', () => {
    const display = { ...DEFAULT_CODE_DISPLAY, lightTheme: 'dracula', darkTheme: 'no-longer-shipped' }
    expect(diffOptions(display, 'split', 'dark', true).theme).toEqual({
      light: 'pierre-light-soft',
      dark: 'pierre-dark-soft',
    })
  })
})

// The renderer has to read what `filePatch` writes, or every diff would lose its name and kind.
describe('filePatch, as the renderer reads it', () => {
  const hunks = '@@ -1,2 +1,2 @@\n a\n-b\n+c'
  const read = (file: Parameters<typeof filePatch>[0]) =>
    processFile(filePatch(file), { isGitDiff: true, throwOnError: true })

  it('reads a change, an addition, a removal and a rename', () => {
    expect(read({ path: 'src/a b.ts', previousPath: null, status: 'modified', patch: hunks })).toMatchObject({
      name: 'src/a b.ts',
      type: 'change',
    })
    expect(read({ path: 'n.ts', previousPath: null, status: 'added', patch: '@@ -0,0 +1 @@\n+x' })).toMatchObject({
      name: 'n.ts',
      type: 'new',
    })
    expect(read({ path: 'o.ts', previousPath: null, status: 'removed', patch: '@@ -1 +0,0 @@\n-x' })).toMatchObject({
      name: 'o.ts',
      type: 'deleted',
    })
    expect(read({ path: 'new.ts', previousPath: 'old.ts', status: 'renamed', patch: hunks })).toMatchObject({
      name: 'new.ts',
      prevName: 'old.ts',
      type: 'rename-changed',
    })
  })

  it('keeps every hunk', () => {
    expect(
      read({ path: 'a.ts', previousPath: null, status: 'modified', patch: `${hunks}\n@@ -20,2 +20,3 @@\n x\n+y\n z` })
        ?.hunks,
    ).toHaveLength(2)
  })
})

describe('ligatures', () => {
  it('are on unless calt is turned off', () => {
    expect(ligaturesOn('')).toBe(true)
    expect(ligaturesOn('"ss01"')).toBe(true)
    expect(ligaturesOn('"calt" 1')).toBe(true)
    expect(ligaturesOn('"calt" 0')).toBe(false)
    expect(ligaturesOn("'ss01', 'calt' off")).toBe(false)
  })

  it('turn off and on again, keeping the other features', () => {
    expect(withLigatures('"ss01", "zero"', false)).toBe('"calt" 0, "ss01", "zero"')
    expect(withLigatures('"calt" 0, "ss01"', true)).toBe('"ss01"')
    expect(withLigatures('normal', false)).toBe('"calt" 0')
    expect(withLigatures('"calt" 0', true)).toBe('')
  })
})

describe('shouldLoadUpFront', () => {
  const diffOf = (path: string, extra: Partial<Parameters<typeof filePatch>[0]> = {}) =>
    processFile(filePatch({ path, previousPath: null, status: 'modified', patch: '@@ -3 +3 @@\n-a\n+b', ...extra }), {
      isGitDiff: true,
      throwOnError: true,
    })!

  it('loads changed markup files, whose hunks may start inside a script block', () => {
    for (const path of ['a.svelte', 'a.vue', 'a.astro', 'a.html', 'a.htm'])
      expect(shouldLoadUpFront(diffOf(path))).toBe(true)
    expect(shouldLoadUpFront(diffOf('new.svelte', { previousPath: 'old.svelte', status: 'renamed' }))).toBe(true)
  })

  it('leaves other languages to load when lines are shown', () => {
    expect(shouldLoadUpFront(diffOf('a.ts'))).toBe(false)
  })

  it('leaves added and removed files, whose patch is the whole file', () => {
    expect(shouldLoadUpFront(diffOf('a.svelte', { status: 'added', patch: '@@ -0,0 +1 @@\n+b' }))).toBe(false)
    expect(shouldLoadUpFront(diffOf('a.svelte', { status: 'removed', patch: '@@ -1 +0,0 @@\n-a' }))).toBe(false)
  })
})
