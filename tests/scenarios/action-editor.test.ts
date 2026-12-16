import type { Action } from '@core/actions/action'
import type { Agent } from '@core/agents/agent'
import { commandAction, promptAction } from '@core/testing/builders'
import { mount } from '@vue/test-utils'
import { describe, expect, it, onTestFinished } from 'vitest'
import type EditDialogComponent from '~/components/actions/EditDialog.vue'
import { claude } from './harness/commentedPr'
import { stubLayout } from './harness/dom'
import { boot, type App } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

const codex: Agent = { ...claude, id: 'codex', name: 'Codex' }
const script: Agent = { ...claude, id: 'script', name: 'Script', terminalStartCommand: null }

/** The editor on an action, or on a new one. It sits outside the mounted component, as any dialog does. */
async function openEditor(action: Action | null, agents: Agent[] = [claude]) {
  const world = createWorld()
  await addRepoToDb(world, 'o/r')
  const app = await boot(world)
  await app.defineAgents(agents)
  await app.defineActions(action ? [action] : [])

  stubLayout()
  const { useAppDialogs } = await import('~/composables/useAppDialogs')
  const { usePreferences } = await import('~/composables/usePreferences')
  const component = (await import('~/components/actions/EditDialog.vue')) as { default: typeof EditDialogComponent }
  useAppDialogs().actionEdit.value = { action }
  const wrapper = mount(component.default, { attachTo: document.body })
  onTestFinished(() => wrapper.unmount())
  await app.passTime(200)

  /** Closes the editor without saving, then opens it on the same again. */
  async function reopen() {
    useAppDialogs().actionEdit.value = null
    await app.passTime(200)
    useAppDialogs().actionEdit.value = { action }
    await app.passTime(200)
  }

  return { editor: editorOn(app), saved: () => usePreferences().actions.value, reopen }
}

/** What the viewer sees and does in the dialog, by the labels its fields have. */
function editorOn(app: App) {
  const TEXTS = 'input, textarea'
  const CHOICES = '[role=radio], [role=switch]'

  /** The field with the label. A kind's radio button is called like its text field, so they're told apart by role. */
  function find(label: string, selector: string) {
    return [...document.querySelectorAll('label')]
      .filter(element => element.textContent.trim() === label)
      .map(element => document.getElementById(element.htmlFor))
      .find(element => element?.matches(selector))
  }

  function field(label: string, selector: string) {
    const found = find(label, selector)
    if (!found) throw new Error(`No ${selector} called ${label}`)
    return found
  }

  const textField = (label: string) => field(label, TEXTS) as HTMLInputElement | HTMLTextAreaElement
  const agentSelect = () => field('Agent', '[role=combobox]')

  async function click(element: HTMLElement) {
    element.click()
    await app.passTime(200)
  }

  const button = (name: string) => {
    const found = [...document.querySelectorAll('button')].find(element => element.textContent.trim() === name)
    if (!found) throw new Error(`No button called ${name}`)
    return found
  }

  return {
    /** Whether there's a switch with the label. */
    hasSwitch: (label: string) => find(label, '[role=switch]') !== undefined,
    text: (label: string) => textField(label).value,
    async type(label: string, text: string) {
      const input = textField(label)
      input.value = text
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await app.settle()
    },
    /** Clicks a radio button or a switch. */
    pick: (label: string) => click(field(label, CHOICES)),
    asksForAgent: () => find('Agent', '[role=combobox]') !== undefined,
    agent: () => agentSelect().textContent.trim(),
    async pickAgent(name: string) {
      agentSelect().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await app.passTime(200)
      const option = [...document.querySelectorAll('[role=option]')].find(
        element => element.textContent.trim() === name,
      )
      if (!option) throw new Error(`No agent called ${name}`)
      option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await app.passTime(200)
    },
    status: () => document.querySelector('form [role=status]')!.textContent.trim(),
    canSave: (name: string) => !button(name).disabled,
    save: (name: string) => click(button(name)),
  }
}

describe('the action editor', () => {
  it('adds a prompt that runs in a terminal', async () => {
    const { editor, saved } = await openEditor(null)
    expect(editor.canSave('Add')).toBe(false)

    await editor.type('Name', 'Explain')
    expect(editor.status()).toBe('Give the action a prompt.')
    await editor.type('Prompt', 'Explain this PR')
    await editor.pick('Takes comments and items')
    await editor.save('Add')

    expect(saved()).toEqual([
      promptAction({ id: expect.any(String) as string, name: 'Explain', prompt: 'Explain this PR' }),
    ])
  })

  it('adds a prompt that runs in the background, which checks nothing out', async () => {
    const { editor, saved } = await openEditor(null)
    await editor.type('Name', 'Review')
    await editor.type('Prompt', 'Review this PR')
    await editor.pick('Checks out the PR')

    await editor.pick('In the background')
    expect(editor.hasSwitch('Checks out the PR')).toBe(false)
    await editor.save('Add')

    expect(saved()).toEqual([
      promptAction({
        id: expect.any(String) as string,
        name: 'Review',
        prompt: 'Review this PR',
        takesItems: false,
        mode: 'background',
      }),
    ])
  })

  it('starts a new action from the defaults, whatever was picked for one that was never saved', async () => {
    const { editor, saved, reopen } = await openEditor(null)
    await editor.pick('In the background')
    await editor.pick('Command')
    await editor.pick('In a terminal')
    await reopen()

    await editor.type('Name', 'Explain')
    await editor.type('Prompt', 'Explain this PR')
    await editor.save('Add')
    await reopen()
    await editor.pick('Command')
    await editor.type('Name', 'Test')
    await editor.type('Command', 'pnpm test')
    await editor.save('Add')

    expect(saved()).toMatchObject([
      { does: 'prompt', mode: 'terminal' },
      { does: 'command', mode: 'background' },
    ])
  })

  it('adds a command that checks the PR out', async () => {
    const { editor, saved } = await openEditor(null)

    await editor.pick('Command')
    expect(editor.hasSwitch('Takes comments and items')).toBe(false)
    await editor.type('Name', 'Get')
    await editor.type('Command', 'gt get')
    await editor.pick('In a terminal')
    await editor.pick('Checks out the PR')
    await editor.save('Add')

    expect(saved()).toEqual([
      commandAction({
        id: expect.any(String) as string,
        name: 'Get',
        command: 'gt get',
        mode: 'terminal',
        checksOutPr: true,
      }),
    ])
  })

  it('keeps a prompt as it was, with its agent and switches', async () => {
    const prompt = promptAction({ agentId: 'codex', checksOutPr: true, repos: ['o/r'] })
    const { editor, saved } = await openEditor(prompt, [claude, codex])
    expect(editor.agent()).toBe('Codex')

    await editor.type('Name', 'Fix comments')
    await editor.save('Save')

    expect(saved()).toEqual([{ ...prompt, name: 'Fix comments' }])
  })

  it('keeps both texts while switching, and saves only the picked kind', async () => {
    const { editor, saved } = await openEditor(promptAction({ agentId: 'codex' }), [claude, codex])

    await editor.pick('Command')
    await editor.type('Command', 'pnpm lint')
    await editor.pick('Prompt')
    expect(editor.text('Prompt')).toBe('Address the comments')
    await editor.pick('Command')
    expect(editor.text('Command')).toBe('pnpm lint')
    await editor.save('Save')

    expect(saved()).toEqual([commandAction({ id: 'address', name: 'Address comments', command: 'pnpm lint' })])
  })

  it('offers the background for a prompt that becomes a command, as for a new one', async () => {
    const { editor, saved } = await openEditor(promptAction())

    await editor.pick('Command')
    await editor.type('Command', 'pnpm lint')
    await editor.save('Save')

    expect(saved()).toMatchObject([{ does: 'command', mode: 'background' }])
  })

  it('keeps how a command runs while switching', async () => {
    const command = commandAction({ mode: 'terminal' })
    const { editor, saved } = await openEditor(command)

    await editor.pick('Prompt')
    await editor.pick('In the background')
    await editor.pick('Command')
    await editor.save('Save')

    expect(saved()).toEqual([command])
  })

  it('keeps a prompt in the background', async () => {
    const prompt = promptAction({ mode: 'background' })
    const { editor, saved } = await openEditor(prompt)

    await editor.save('Save')

    expect(saved()).toEqual([prompt])
  })
})

describe('the agent of a prompt', () => {
  it('is only asked for with more than one', async () => {
    const { editor } = await openEditor(promptAction())

    expect(editor.asksForAgent()).toBe(false)
  })

  it('can be picked, and put back to the default', async () => {
    const { editor, saved } = await openEditor(promptAction(), [claude, codex])
    expect(editor.agent()).toBe('Default agent')

    await editor.pickAgent('Codex')
    expect(editor.agent()).toBe('Codex')
    await editor.pickAgent('Default agent')
    await editor.save('Save')

    expect(saved()).toEqual([promptAction()])
  })

  it('is the default once the picked one is deleted', async () => {
    const { editor, saved } = await openEditor(promptAction({ agentId: 'gone' }), [claude, codex])
    expect(editor.agent()).toBe('Default agent')

    await editor.save('Save')

    expect(saved()).toEqual([promptAction()])
  })

  it('without a terminal command says so, and the action can still be saved', async () => {
    const { editor } = await openEditor(promptAction({ agentId: 'script' }), [claude, script])

    expect(editor.status()).toBe('Script has no terminal command')
    expect(editor.canSave('Save')).toBe(true)

    // In the background it needs none.
    await editor.pick('In the background')
    expect(editor.status()).toBe('')
  })
})
