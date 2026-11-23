import { describe, expect, it } from 'vitest'
import { DEFAULT_EDITOR, editorEnv, editorLabel, editorLaunch, editorSettingFrom, vscodeLink } from './editor'

const file = { folder: '/w/site3', file: 'src/a.ts', line: 12 }
const folder = { folder: '/w/site3' }

describe('editorLaunch', () => {
  it('opens VS Code on the folder, going to the file by its full path', () => {
    expect(editorLaunch({ kind: 'preset', id: 'vscode' }, file)).toEqual({
      kind: 'program',
      program: 'code',
      args: ['/w/site3', '-g', '/w/site3/src/a.ts:12'],
    })
    expect(editorLaunch({ kind: 'preset', id: 'cursor' }, folder)).toEqual({
      kind: 'program',
      program: 'cursor',
      args: ['/w/site3'],
    })
  })

  it('gives Zed the folder and the file', () => {
    expect(editorLaunch({ kind: 'preset', id: 'zed' }, { ...file, line: null })).toEqual({
      kind: 'program',
      program: 'zed',
      args: ['/w/site3', '/w/site3/src/a.ts'],
    })
  })

  it('runs a custom command as written', () => {
    expect(editorLaunch({ kind: 'custom', command: 'subl "$CODECOMMS_FOLDER"' }, file)).toEqual({
      kind: 'shell',
      command: 'subl "$CODECOMMS_FOLDER"',
    })
  })
})

describe('editorEnv', () => {
  it('names the folder, the file by its full path and the line', () => {
    expect(editorEnv(file)).toEqual({
      CODECOMMS_FOLDER: '/w/site3',
      CODECOMMS_FILE: '/w/site3/src/a.ts',
      CODECOMMS_LINE: '12',
    })
  })

  it('leaves the file and line empty for a folder', () => {
    expect(editorEnv(folder)).toEqual({ CODECOMMS_FOLDER: '/w/site3', CODECOMMS_FILE: '', CODECOMMS_LINE: '' })
  })
})

describe('editorSettingFrom', () => {
  it('keeps a setting it knows', () => {
    expect(editorSettingFrom({ kind: 'preset', id: 'zed' })).toEqual({ kind: 'preset', id: 'zed' })
    expect(editorSettingFrom({ kind: 'custom', command: 'subl .' })).toEqual({ kind: 'custom', command: 'subl .' })
  })

  it('falls back to the default for anything else', () => {
    expect(editorSettingFrom({ kind: 'preset', id: 'atom' })).toEqual(DEFAULT_EDITOR)
    expect(editorSettingFrom({ kind: 'custom' })).toEqual(DEFAULT_EDITOR)
    expect(editorSettingFrom(null)).toEqual(DEFAULT_EDITOR)
  })
})

describe('editorLabel', () => {
  it('names a preset, and not a custom command', () => {
    expect(editorLabel({ kind: 'preset', id: 'windsurf' })).toBe('Windsurf')
    expect(editorLabel({ kind: 'custom', command: 'x' })).toBe('your editor')
  })
})

describe('vscodeLink', () => {
  it('builds a link with a line', () => {
    expect(vscodeLink({ folder: '/Users/me/code', file: 'src/a.ts', line: 12 })).toBe(
      'vscode://file/Users/me/code/src/a.ts:12',
    )
  })

  it('tolerates a trailing slash and no line', () => {
    expect(vscodeLink({ folder: '/code/', file: 'a.ts', line: null })).toBe('vscode://file/code/a.ts')
  })

  it("encodes characters a URL can't hold", () => {
    expect(vscodeLink({ folder: '/my code', file: 'a#b.ts', line: 1 })).toBe('vscode://file/my%20code/a%23b.ts:1')
  })

  it('opens a folder', () => {
    expect(vscodeLink({ folder: '/w/site3' })).toBe('vscode://file/w/site3')
  })
})
