import { describe, expect, it } from 'vitest'
import type { Agent } from '../agents/agent'
import { commandAction, promptAction } from '../testing/builders'
import {
  actionsForRepo,
  agentFor,
  isBackgroundPrompt,
  programOf,
  storedActions,
  takesItems,
  takesNote,
  validateAction,
  type Action,
} from './action'

const command = commandAction()
const prompt = promptAction()

const claude: Agent = {
  id: 'claude',
  name: 'Claude Code',
  startCommand: 'claude -p',
  continueCommand: null,
  forkCommand: null,
  terminalStartCommand: 'claude "$RVU_PROMPT"',
  terminalContinueCommand: null,
}
const codex: Agent = { ...claude, id: 'codex', name: 'Codex' }

const action = (name: string, repos: string[] | null): Action => ({ ...command, id: name, name, repos })

describe('storedActions', () => {
  it('reads actions saved before prompts', () => {
    const saved = { id: 'd', name: 'Dev', command: 'pnpm dev', mode: 'interactive', repos: ['o/r'] }
    expect(storedActions([saved])).toEqual([
      {
        id: 'd',
        name: 'Dev',
        does: 'command',
        command: 'pnpm dev',
        mode: 'terminal',
        checksOutPr: false,
        repos: ['o/r'],
      },
    ])
  })

  it('keeps background commands and current actions as they are', () => {
    const background = { id: 'b', name: 'Test', command: 'pnpm test', mode: 'background', repos: null }
    expect(storedActions([background])[0]).toMatchObject({ does: 'command', mode: 'background' })
    expect(storedActions([command, prompt])).toEqual([command, prompt])
  })

  it('reads nothing as no actions', () => {
    expect(storedActions(null)).toEqual([])
  })
})

describe('validateAction', () => {
  it('needs a name and a command', () => {
    expect(validateAction({ ...command, name: ' ' })).not.toBeNull()
    expect(validateAction({ ...command, command: '  ' })).not.toBeNull()
    expect(validateAction(command)).toBeNull()
  })

  it('needs a name and a prompt', () => {
    expect(validateAction({ ...prompt, name: ' ' })).not.toBeNull()
    expect(validateAction({ ...prompt, prompt: '  ' })).not.toBeNull()
    expect(validateAction(prompt)).toBeNull()
  })
})

describe('what an action takes', () => {
  it('takes items and a note by what its command uses', () => {
    expect(takesItems({ ...command, command: 'fix "$RVU_ITEMS"' })).toBe(true)
    expect(takesItems({ ...command, command: 'echo $RVU_ITEMS_COUNT' })).toBe(false)
    expect(takesNote({ ...command, command: 'say "${RVU_NOTE}"' })).toBe(true)
    expect(takesNote(command)).toBe(false)
  })

  it('always takes a note for a prompt, and items as it says', () => {
    expect(takesNote(prompt)).toBe(true)
    expect(takesItems(prompt)).toBe(true)
    expect(takesItems({ ...prompt, takesItems: false })).toBe(false)
  })
})

describe('agentFor', () => {
  it('is the agent the prompt picks while there is one, or else the default', () => {
    expect(agentFor({ ...prompt, agentId: 'codex' }, [claude, codex], 'claude')).toBe(codex)
    expect(agentFor({ ...prompt, agentId: 'gone' }, [claude, codex], 'codex')).toBe(codex)
    expect(agentFor(prompt, [claude, codex], null)).toBe(claude)
    expect(agentFor(prompt, [], null)).toBeNull()
  })
})

describe('programOf', () => {
  const noTerminal = { ...claude, terminalStartCommand: null }

  it('says why a prompt can’t run', () => {
    expect(programOf(prompt, [noTerminal], null)).toEqual({ ok: false, problem: 'Claude Code has no terminal command' })
    expect(programOf(prompt, [], null)).toEqual({ ok: false, problem: 'Add an agent in Settings first' })
    expect(programOf({ ...prompt, agentId: 'gone' }, [claude], null)).toMatchObject({ ok: true })
  })

  it('starts a command as written, with no agent', () => {
    expect(programOf(command, [], null)).toEqual({ ok: true, command: command.command, agent: null })
  })

  it('starts a terminal prompt with its agent’s terminal command', () => {
    expect(programOf(prompt, [claude], null)).toEqual({ ok: true, command: claude.terminalStartCommand, agent: claude })
  })

  it('starts a background prompt with its agent’s start command, which needs no terminal command', () => {
    expect(programOf({ ...prompt, mode: 'background' }, [noTerminal], null)).toEqual({
      ok: true,
      command: noTerminal.startCommand,
      agent: noTerminal,
    })
  })
})

describe('isBackgroundPrompt', () => {
  it('is neither a command in the background nor a prompt in a terminal', () => {
    expect(isBackgroundPrompt({ ...prompt, mode: 'background' })).toBe(true)
    expect(isBackgroundPrompt(prompt)).toBe(false)
    expect(isBackgroundPrompt(command)).toBe(false)
  })
})

describe('actionsForRepo', () => {
  const actions = [action('Sync', ['o/b']), action('Deploy', null), action('Test', ['o/a', 'o/b'])]

  it('keeps actions for every repo and those listing this one, by name', () => {
    expect(actionsForRepo(actions, 'o/a').map(a => a.name)).toEqual(['Deploy', 'Test'])
    expect(actionsForRepo(actions, 'o/b').map(a => a.name)).toEqual(['Deploy', 'Sync', 'Test'])
  })

  it('keeps only the ones for all repos in a repo nothing lists', () => {
    expect(actionsForRepo(actions, 'o/c').map(a => a.name)).toEqual(['Deploy'])
  })
})
