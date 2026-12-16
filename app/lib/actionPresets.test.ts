import { describe, expect, it } from 'vitest'
import { validateAction } from '@core/actions/action'
import { PR_VARIABLES } from '@core/actions/env'
import { ACTION_PRESETS } from './actionPresets'

/** The text outside double quotes, where an expanded variable would be split into words. */
function unquoted(command: string): string {
  return command
    .split('"')
    .filter((_, index) => index % 2 === 0)
    .join(' ')
}

describe('ACTION_PRESETS', () => {
  it('every preset can be saved', () => {
    for (const preset of ACTION_PRESETS)
      expect(
        validateAction({ ...preset, id: preset.name, does: 'command', checksOutPr: false, repos: null }),
      ).toBeNull()
  })

  it('names are unique', () => {
    const names = ACTION_PRESETS.map(preset => preset.name)
    expect(new Set(names).size).toBe(ACTION_PRESETS.length)
  })

  it('known variables', () => {
    const known = PR_VARIABLES.map(variable => variable.name)
    const used = ACTION_PRESETS.flatMap(preset => [...preset.command.matchAll(/\$(RVU_\w+)/g)].map(match => match[1]))

    expect(used.length).toBeGreaterThan(0)
    for (const name of used) expect(known).toContain(name)
  })

  it('quoted', () => {
    for (const preset of ACTION_PRESETS) expect(unquoted(preset.command)).not.toContain('$RVU_')
  })

  // xargs splits on spaces and quotes unless the names come NUL-separated.
  it('file names stay whole', () => {
    for (const preset of ACTION_PRESETS.filter(preset => preset.command.includes('xargs'))) {
      expect(preset.command).toContain('xargs -0')
    }
  })

  // A run's terminal makes test runners like vitest start in watch mode, which never ends.
  it('tests run once', () => {
    const testing = ACTION_PRESETS.filter(preset => preset.command.includes('pnpm test'))
    expect(testing.length).toBeGreaterThan(0)
    for (const preset of testing) expect(preset.command).toContain('CI=1 pnpm test')
  })

  it('one of each kind', () => {
    const commands = ACTION_PRESETS.map(preset => preset.command)
    expect(commands.some(command => command.startsWith('claude '))).toBe(true)
    expect(commands.some(command => command.startsWith('codex '))).toBe(true)
    expect(commands.some(command => command.includes('git '))).toBe(true)
  })
})
