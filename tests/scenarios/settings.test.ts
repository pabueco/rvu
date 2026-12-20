import type { LinkRule } from '@core/domain/commentLinks'
import { describe, expect, it } from 'vitest'
import { DEFAULT_DOCUMENT_READING } from '~/lib/documentReading'
import { addRepoToDb, createWorld } from './harness/world'
import { boot, SIZE_BOUNDS, type SettingName } from './harness/driver'

const { UI_ZOOM, CONTENT_TEXT_SIZE, IMAGE_MAX_WIDTH } = SIZE_BOUNDS

const linkRule: LinkRule = {
  id: 'storybook',
  label: 'Storybook',
  repo: null,
  author: 'github-actions',
  marker: 'storybook-deployed',
  links: [{ label: null, urlIncludes: 'storybook' }],
}

/** A value that isn't the default, and what the setting holds afterwards. A setting without a row is a type error. */
const changes: Record<SettingName, [value: unknown, expected: unknown]> = {
  overviewFilter: ['mine', 'mine'],
  overviewSort: ['activity', 'activity'],
  ignoredLogins: [['dependabot'], ['dependabot']],
  countedBots: [['ci-bot'], ['ci-bot']],
  reviewBots: [['review-bot'], ['review-bot']],
  requireAllApprovals: [false, false],
  linkRules: [[linkRule], [linkRule]],
  titleFormat: ['{type}: {title}', '{type}: {title}'],
  prListDensity: ['compact', 'compact'],
  replyPlacement: ['right', 'right'],
  splitPreview: [true, true],
  showAvatars: [false, false],
  sidebarHidden: [true, true],
  uiZoom: [UI_ZOOM.max + 500, UI_ZOOM.max],
  contentTextSize: [CONTENT_TEXT_SIZE.min - 5, CONTENT_TEXT_SIZE.min],
  documentReading: [
    { textSize: CONTENT_TEXT_SIZE.max + 5, lineSpacing: 1.35 + 0.05 },
    { ...DEFAULT_DOCUMENT_READING, textSize: CONTENT_TEXT_SIZE.max, lineSpacing: 1.4 },
  ],
  documentMarksHidden: [true, true],
  imageMaxWidth: [IMAGE_MAX_WIDTH.max + 5000, IMAGE_MAX_WIDTH.max],
  showInMenuBar: [false, false],
  inspection: [
    { steps: ['a'], checkActionId: 'b' },
    { steps: ['a'], checkActionId: 'b' },
  ],
}

describe('settings', () => {
  it.each(Object.entries(changes) as [SettingName, [unknown, unknown]][])(
    'every setting is saved and comes back after a restart: %s',
    async (name, [value, expected]) => {
      const app = await boot()
      expect(app.setting(name)).not.toEqual(expected)

      await app.changeSetting(name, value)
      expect(app.setting(name)).toEqual(expected)

      const restarted = await app.restart()
      expect(restarted.setting(name)).toEqual(expected)
    },
  )
})

describe('choosing a checkout', () => {
  it('saves the folder picked in the native picker', async () => {
    const world = createWorld()
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    world.chosenFolder = '/Users/me/code/r'

    await app.chooseCheckout('o/r')

    expect(app.checkouts()).toEqual({ 'o/r': '/Users/me/code/r' })
  })

  it('leaves the checkout alone when the picker is cancelled', async () => {
    const world = createWorld()
    await addRepoToDb(world, 'o/r')
    const app = await boot(world)
    await app.setCheckout('o/r', '/old')
    world.chosenFolder = null

    await app.chooseCheckout('o/r')

    expect(app.checkouts()).toEqual({ 'o/r': '/old' })
  })
})
