import { describe, expect, it } from 'vitest'
import { anna, me, pr, snapshot } from '@core/testing/builders'
import { boot, STACK_NAMING_DEBOUNCE_MS } from './harness/driver'
import { addRepoToDb, createWorld } from './harness/world'

/** PRs 1, 2 and 3, each based on the branch of the one before. */
const chain = (authors: (typeof me)[], extra: (number: number) => Parameters<typeof pr>[1] = () => ({})) =>
  authors.map((author, i) => {
    const number = i + 1
    return pr(number, {
      title: `Step ${number}`,
      author,
      baseRef: number === 1 ? 'main' : `b${number - 1}`,
      headRef: `b${number}`,
      ...extra(number),
    })
  })

async function worldWithStack(authors = [me, me, me], extra?: Parameters<typeof chain>[1]) {
  const world = createWorld()
  world.github.seed(...chain(authors, extra).map(pullRequest => snapshot(pullRequest)))
  await addRepoToDb(world, 'o/r')
  return world
}

describe('stacks', () => {
  it('PRs based on each other show as one stack in order', async () => {
    const world = await worldWithStack()
    // Not part of the stack: it's based on the trunk, and nothing is based on it.
    world.github.seed(snapshot(pr(4, { title: 'Alone', author: me })))
    const app = await boot(world)

    await app.openStack(2)

    expect(app.stack()).toEqual({ title: 'Stack #1', prs: [3, 2, 1] })
    await app.openStack(4)
    expect(app.stack()).toBeNull()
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

  it('stepping to the next PR that is yours', async () => {
    // Anna asks the viewer to review the PRs above the bottom one, which is the viewer's draft.
    const world = await worldWithStack([me, anna, anna], number => ({
      isDraft: number === 1,
      reviewRequests: number > 1 ? [{ kind: 'user', login: 'me' }] : [],
    }))
    const app = await boot(world)
    await app.openStack(1)

    // It goes by the stack's order, top first, and wraps past the draft.
    await app.nextYoursInStack()
    expect(app.place().prKey).toBe('o/r#3')
    await app.nextYoursInStack()
    expect(app.place().prKey).toBe('o/r#2')
    await app.nextYoursInStack()
    expect(app.place().prKey).toBe('o/r#3')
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
    await app.openStack(1)
    expect(app.stack()?.title).toBe('Stack #1')

    await app.passTime(STACK_NAMING_DEBOUNCE_MS)
    expect(app.stack()?.title).toBe(NAME)

    // A model that has gone away can't take the name back.
    world.llm.status = 'unavailable'
    const reopened = await boot(world)
    await reopened.openStack(1)
    await reopened.passTime(STACK_NAMING_DEBOUNCE_MS)
    expect(reopened.stack()?.title).toBe(NAME)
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
    await app.openStack(1)

    await app.setNamingStyle('One word, lower case.')
    // Names already made stay until asked for again.
    expect(app.stack()?.title).toBe(NAME)
    expect(world.llm.prompts).toHaveLength(1)

    await app.regenerateStackNames()
    expect(app.stack()?.title).toBe('Exports')
    expect(world.llm.prompts).toHaveLength(2)
    expect(world.llm.prompts[1]!.system).toContain('One word, lower case.')
    expect(world.llm.prompts[0]!.system).not.toContain('One word, lower case.')
  })

  it('with the model unavailable, stacks stay unnamed and nothing breaks', async () => {
    for (const status of ['unavailable', 'not_installed'] as const) {
      const world = await worldWithStack()
      world.llm.status = status
      const app = await boot(world)

      await app.passTime(STACK_NAMING_DEBOUNCE_MS)
      await app.openStack(1)

      expect(app.phase()).toBe('ready')
      expect(app.stack()).toEqual({ title: 'Stack #1', prs: [3, 2, 1] })
      expect(world.llm.prompts).toEqual([])
      expect(world.toasts).toEqual([])
    }
  })
})
