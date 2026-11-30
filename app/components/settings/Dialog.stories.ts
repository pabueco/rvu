import preview from '../../../.storybook/preview'
import { API, WEB } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { useAppDialogs, type SettingsPane } from '~/composables/useAppDialogs'
import Dialog from './Dialog.vue'

const meta = preview.meta({
  component: Dialog,
  args: { open: true },
  decorators: [withWorkspace({ repos: [WEB, API] })],
  parameters: { layout: 'fullscreen' },
})

// The pane, without going through `openSettings`, whose open flag would outlive the story.
const on = (pane: SettingsPane) => withWorkspace({ setup: () => void (useAppDialogs().settingsPane.value = pane) })

export const General = meta.story({ decorators: [on('general')] })
export const Notifications = meta.story({ decorators: [on('notifications')] })
export const Appearance = meta.story({ decorators: [on('appearance')] })
export const Replying = meta.story({ decorators: [on('replying')] })
export const Code = meta.story({ decorators: [on('code')] })
export const People = meta.story({ decorators: [on('people')] })
export const Links = meta.story({ decorators: [on('links')] })
export const Actions = meta.story({ decorators: [on('actions')] })
export const Repos = meta.story({ decorators: [on('repos')] })
