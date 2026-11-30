import preview from '../../../.storybook/preview'
import GitHubPanel from './GitHubPanel.vue'

const meta = preview.meta({ component: GitHubPanel, args: { checking: false } })

const status = { installed: true, version: '2.80.0', path: '/opt/homebrew/bin/gh', loggedIn: false, message: null }

export const NotInstalled = meta.story({
  args: { status: { ...status, installed: false, version: null, path: null } },
})

export const SignedOut = meta.story({ args: { status } })

export const Checking = meta.story({ args: { status, checking: true } })

/** A token GitHub rejected: it only checks again when asked. */
export const TokenRejected = meta.story({
  args: { status: { ...status, message: 'The token in gh is no longer valid.' }, manual: true },
})
