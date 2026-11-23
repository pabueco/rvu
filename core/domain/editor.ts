/** What to open: a folder, or a file in it at a line. */
export interface EditorTarget {
  folder: string
  /** Relative to the folder. */
  file?: string
  line?: number | null
}

export type EditorId = 'vscode' | 'cursor' | 'windsurf' | 'zed' | 'vscodium'

export type EditorSetting =
  | { kind: 'preset'; id: EditorId }
  /** The viewer's own shell command, which gets the target as `EDITOR_VARIABLES`. */
  | { kind: 'custom'; command: string }

export const DEFAULT_EDITOR: EditorSetting = { kind: 'preset', id: 'vscode' }

/** How the app starts the editor. A preset runs without a shell, so a path is only ever an argument. */
export type EditorLaunch = { kind: 'program'; program: string; args: string[] } | { kind: 'shell'; command: string }

interface EditorPreset {
  id: EditorId
  label: string
  program: string
  args: (target: EditorTarget) => string[]
}

const absolute = (target: EditorTarget, file: string) => `${target.folder.replace(/\/+$/, '')}/${file}`
const fileAt = (target: EditorTarget, file: string) =>
  `${absolute(target, file)}${target.line ? `:${target.line}` : ''}`

/** VS Code and its forks open the folder's window, and go to the file in it. */
const vscodeArgs = (target: EditorTarget) =>
  target.file ? [target.folder, '-g', fileAt(target, target.file)] : [target.folder]

export const EDITOR_PRESETS: EditorPreset[] = [
  { id: 'vscode', label: 'VS Code', program: 'code', args: vscodeArgs },
  { id: 'cursor', label: 'Cursor', program: 'cursor', args: vscodeArgs },
  { id: 'windsurf', label: 'Windsurf', program: 'windsurf', args: vscodeArgs },
  {
    id: 'zed',
    label: 'Zed',
    program: 'zed',
    args: target => (target.file ? [target.folder, fileAt(target, target.file)] : [target.folder]),
  },
  { id: 'vscodium', label: 'VSCodium', program: 'codium', args: vscodeArgs },
]

const presetOf = (id: EditorId) => EDITOR_PRESETS.find(preset => preset.id === id)!

/** The stored setting, if it's still one this knows, as a preset can be dropped. Otherwise the default. */
export function editorSettingFrom(stored: unknown): EditorSetting {
  if (typeof stored !== 'object' || stored === null) return DEFAULT_EDITOR
  const value = stored as { kind?: unknown; id?: unknown; command?: unknown }
  if (value.kind === 'custom' && typeof value.command === 'string') return { kind: 'custom', command: value.command }
  const preset = value.kind === 'preset' ? EDITOR_PRESETS.find(p => p.id === value.id) : undefined
  return preset ? { kind: 'preset', id: preset.id } : DEFAULT_EDITOR
}

export const editorLabel = (setting: EditorSetting) =>
  setting.kind === 'preset' ? presetOf(setting.id).label : 'your editor'

/** The command a preset runs, to name it when it isn't installed. */
export const editorProgram = (setting: EditorSetting) =>
  setting.kind === 'preset' ? presetOf(setting.id).program : null

export function editorLaunch(setting: EditorSetting, target: EditorTarget): EditorLaunch {
  if (setting.kind === 'custom') return { kind: 'shell', command: setting.command }
  const preset = presetOf(setting.id)
  return { kind: 'program', program: preset.program, args: preset.args(target) }
}

export const EDITOR_VARIABLES = [
  { name: 'CODECOMMS_FOLDER', description: 'Where the PR is checked out' },
  { name: 'CODECOMMS_FILE', description: 'The file, as a full path. Empty when opening the folder' },
  { name: 'CODECOMMS_LINE', description: 'The line to go to. Empty when there’s none' },
] as const

/** Variables, never text put into the command, because a file's path is other people's text. */
export function editorEnv(target: EditorTarget): Record<(typeof EDITOR_VARIABLES)[number]['name'], string> {
  return {
    CODECOMMS_FOLDER: target.folder,
    CODECOMMS_FILE: target.file ? absolute(target, target.file) : '',
    CODECOMMS_LINE: target.file && target.line ? String(target.line) : '',
  }
}

/** A `vscode://` link, for VS Code without its `code` command. */
export function vscodeLink(target: EditorTarget): string {
  const path = target.file ? absolute(target, target.file) : target.folder
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  return `vscode://file${encoded}${target.file && target.line ? `:${target.line}` : ''}`
}
