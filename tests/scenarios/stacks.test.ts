import { describe, expect, it } from 'vitest'
import { me, pr, snapshot } from '@core/testing/builders'
import { boot, STACK_NAMING_DEBOUNCE_MS } from './harness/driver'
import { addRepoToDb, addSettingToDb, createWorld, type World } from './harness/world'

/** PRs 1, 2 and 3, each based on the branch of the one before. */
const chain = (authors: (typeof me)[]) =>
  authors.map((author, i) => {
    const number = i + 1
    return pr(number, {
      title: `Step ${number}`,
      author,
      baseRef: number === 1 ? 'main' : `b${number - 1}`,
      headRef: `b${number}`,
    })
  })

async function worldWithStack(authors = [me, me, me]) {
  const world = createWorld()
  world.github.seed(...chain(authors).map(pullRequest => snapshot(pullRequest)))
  await addRepoToDb(world, 'o/r')
  return world
}

describe('stacks', () => {
  it('PRs based on each other show as one stack in order, and g s opens it', async () => {
    const world = await worldWithStack()
    // Not part of the stack: it's based on the trunk, and nothing is based on it.
    world.github.seed(snapshot(pr(4, { title: 'Alone', author: me })))
    const app = await boot(world)

    await app.openPr(2)
    await app.shortcut('goStack')
    expect(app.place()).toMatchObject({ kind: 'stack', prKey: 'o/r#3' })
    expect(app.stackPage()).toEqual({ title: 'Stack #1', prs: [3, 2, 1] })
    await app.openPr(4)
    await app.shortcut('goStack')
    expect(app.place()).toMatchObject({ kind: 'pr', prKey: 'o/r#4' })
  })

  it('collapsing a stack is remembered', async () => {
    const world = await worldWithStack()
    const app = await boot(world)
    expect(app.overviewStacks()).toEqual([{ root: 1, title: 'Stack #1', prs: [3, 2, 1], open: false }])

    await app.toggleOverviewStack(1)
    expect(app.overviewStacks().map(s => s.open)).toEqual([true])

    const reopened = await app.restart()
    expect(reopened.overviewStacks().map(s => s.open)).toEqual([true])

    await reopened.toggleOverviewStack(1)
    expect((await reopened.restart()).overviewStacks().map(s => s.open)).toEqual([false])
  })
})

describe('stack names', () => {
  const NAME = 'Export error handling'

  async function worldWithModel() {
    const world = await worldWithStack()
    world.llm.status = 'ready'
    return world
  }

  it('a stack without a saved name gets one from the model and keeps it across restarts', async () => {
    const world = await worldWithModel()
    world.llm.queue(NAME)
    const app = await boot(world)
    await app.openStackPage(1)
    expect(app.stackPage()?.title).toBe('Stack #1')

    await app.passTime(STACK_NAMING_DEBOUNCE_MS)
    expect(app.stackPage()?.title).toBe(NAME)

    // A model that has gone away can't take the name back.
    world.llm.status = 'unavailable'
    const reopened = await boot(world)
    await reopened.openStackPage(1)
    await reopened.passTime(STACK_NAMING_DEBOUNCE_MS)
    expect(reopened.stackPage()?.title).toBe(NAME)
  })

  it('the same stack is not named twice', async () => {
    const world = await worldWithModel()
    world.llm.queue(NAME)
    const app = await boot(world)
    await app.passTime(STACK_NAMING_DEBOUNCE_MS)
    expect(world.llm.prompts).toHaveLength(1)
    expect(world.llm.prompts[0]!.prompt).toBe('Pull requests:\n- Step 3\n- Step 2\n- Step 1\n\nName:')

    // Its PRs didn't change, so neither time passing nor a restart asks again.
    await app.passTime(10 * STACK_NAMING_DEBOUNCE_MS)
    const reopened = await app.restart()
    await reopened.passTime(STACK_NAMING_DEBOUNCE_MS)

    expect(world.llm.prompts).toHaveLength(1)
  })

  it('changing the naming style renames on request', async () => {
    const world = await worldWithModel()
    world.llm.queue(NAME, 'Exports')
    const app = await boot(world)
    await app.passTime(STACK_NAMING_DEBOUNCE_MS)
    await app.openStackPage(1)

    await app.setNamingStyle('One word, lower case.')
    // Names already made stay until asked for again.
    expect(app.stackPage()?.title).toBe(NAME)
    expect(world.llm.prompts).toHaveLength(1)

    await app.regenerateStackNames()
    expect(app.stackPage()?.title).toBe('Exports')
    expect(world.llm.prompts).toHaveLength(2)
    expect(world.llm.prompts[1]!.system).toContain('One word, lower case.')
    expect(world.llm.prompts[0]!.system).not.toContain('One word, lower case.')
  })

  it('a typed name replaces the generated one, survives regenerating all and shows with naming off', async () => {
    const world = await worldWithModel()
    world.llm.queue(NAME)
    const app = await boot(world)
    await app.passTime(STACK_NAMING_DEBOUNCE_MS)
    await app.openStackPage(1)

    await app.renameStack('  My   stack ')
    expect(app.stackPage()?.title).toBe('My stack')

    await app.regenerateStackNames()
    await app.passTime(STACK_NAMING_DEBOUNCE_MS)
    expect(app.stackPage()?.title).toBe('My stack')
    expect(world.llm.prompts).toHaveLength(1)

    await addSettingToDb(world, 'llmProvider', 'off')
    const reopened = await app.restart()
    await reopened.openStackPage(1)
    expect(reopened.stackPage()?.title).toBe('My stack')
  })

  it('a name typed while the model is still answering stays', async () => {
    const world = await worldWithModel()
    world.llm.queue(NAME)
    world.llm.hold()
    const app = await boot(world)
    await app.passTime(STACK_NAMING_DEBOUNCE_MS)
    expect(world.llm.prompts).toHaveLength(1)

    await app.openStackPage(1)
    await app.renameStack('Mine')
    world.llm.release()
    await app.settle()

    expect(app.stackPage()?.title).toBe('Mine')
  })

  it('clearing a typed name brings back the stack’s own name', async () => {
    const app = await boot(await worldWithStack())
    await app.openStackPage(1)

    await app.renameStack('Mine')
    expect(app.stackPage()?.title).toBe('Mine')

    await app.renameStack('')
    expect(app.stackPage()?.title).toBe('Stack #1')
  })

  it('regenerating asks for a different name and replaces a typed one', async () => {
    const world = await worldWithModel()
    world.llm.queue(NAME, 'Exports')
    const app = await boot(world)
    await app.passTime(STACK_NAMING_DEBOUNCE_MS)
    await app.openStackPage(1)
    await app.renameStack('Mine')

    await app.regenerateStackName()

    expect(app.stackPage()?.title).toBe('Exports')
    expect(world.llm.prompts[1]!.prompt).toContain('Pick a name other than: Mine')
    expect(world.toasts).toEqual([])
  })

  it.each([
    ['the same name', (world: World) => world.llm.queue(NAME)],
    ['nothing usable', (world: World) => world.llm.queue('***')],
    ['an unavailable model', (world: World) => (world.llm.status = 'unavailable')],
  ])('a regenerate that brings %s keeps the name and says so', async (_, then) => {
    const world = await worldWithModel()
    world.llm.queue(NAME)
    const app = await boot(world)
    await app.passTime(STACK_NAMING_DEBOUNCE_MS)
    await app.openStackPage(1)
    then(world)

    await app.regenerateStackName()

    expect(app.stackPage()?.title).toBe(NAME)
    expect(world.toasts).toEqual([{ title: 'No new name came back, so the name stays.', color: 'error' }])
  })

  it('names saved before typed names existed are cleared by regenerating all', async () => {
    const world = await worldWithModel()
    await addSettingToDb(world, 'stackNames:o/r', [{ name: 'Legacy', prKeys: ['o/r#1', 'o/r#2', 'o/r#3'] }])
    world.llm.queue('Exports')
    const app = await boot(world)
    await app.openStackPage(1)
    expect(app.stackPage()?.title).toBe('Legacy')

    await app.regenerateStackNames()
    expect(app.stackPage()?.title).toBe('Exports')
  })

  it('with the model unavailable, stacks stay unnamed and nothing breaks', async () => {
    for (const status of ['unavailable', 'not_installed'] as const) {
      const world = await worldWithStack()
      world.llm.status = status
      const app = await boot(world)

      await app.passTime(STACK_NAMING_DEBOUNCE_MS)
      await app.openStackPage(1)

      expect(app.phase()).toBe('ready')
      expect(app.stackPage()).toEqual({ title: 'Stack #1', prs: [3, 2, 1] })
      expect(world.llm.prompts).toEqual([])
      expect(world.toasts).toEqual([])
    }
  })
})
