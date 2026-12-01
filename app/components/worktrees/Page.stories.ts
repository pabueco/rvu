import preview from '../../../.storybook/preview'
import { API, WEB, hoursAgo, prs, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { checkoutsPreference } from '~/composables/preferences/settings'
import Page from './Page.vue'

const checkouts = { [WEB]: '/Users/sam/code/web', [API]: '/Users/sam/code/api' }

const meta = preview.meta({
  component: Page,
  decorators: [
    inFrame('w-[1100px] h-[600px]'),
    withWorkspace({
      repos: [WEB, API],
      snapshots,
      selection: { kind: 'worktrees' },
      setup: () => void checkoutsPreference.set(checkouts),
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const FourWorktrees = meta.story({
  decorators: [
    withWorkspace({
      worktrees: {
        [WEB]: [
          {
            repo: WEB,
            path: checkouts[WEB],
            branch: 'main',
            head: 'm1',
            isMain: true,
            changes: 0,
            counts: null,
            lastCommitAt: hoursAgo(20),
          },
          {
            repo: WEB,
            path: '/Users/sam/code/web-refresh',
            branch: prs.refreshTokens.headRef,
            head: prs.refreshTokens.headOid,
            isMain: false,
            changes: 3,
            counts: { ahead: 1, behind: 0 },
            lastCommitAt: hoursAgo(1),
          },
        ],
        [API]: [
          {
            repo: API,
            path: checkouts[API],
            branch: 'main',
            head: 'm2',
            isMain: true,
            changes: 1,
            counts: null,
            lastCommitAt: hoursAgo(50),
          },
          {
            repo: API,
            path: '/Users/sam/code/api-review',
            branch: prs.rateLimit.headRef,
            head: prs.rateLimit.headOid,
            isMain: false,
            changes: 0,
            counts: { ahead: 0, behind: 2 },
            lastCommitAt: hoursAgo(26),
          },
        ],
      },
    }),
  ],
})

export const NoWorktrees = meta.story({})

export const NoCheckouts = meta.story({
  decorators: [withWorkspace({ setup: () => void checkoutsPreference.set({}) })],
})
