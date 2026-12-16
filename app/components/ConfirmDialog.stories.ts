import preview from '../../.storybook/preview'
import { WEB, checkouts, prs, runs, session, snapshotOf, snapshots } from '../../.storybook/fixtures'
import { withWorkspace } from '../../.storybook/workspace'
import { checkoutsPreference } from '~/composables/preferences/settings'
import { useAppDialogs } from '~/composables/useAppDialogs'
import { usePrActions } from '~/composables/usePrActions'
import { usePrCommands } from '~/composables/usePrCommands'
import ConfirmDialog from './ConfirmDialog.vue'

const meta = preview.meta({ component: ConfirmDialog, parameters: { layout: 'fullscreen' } })

/** Another PR's checkout would switch the branch under two runs. */
export const SwitchBranch = meta.story({
  decorators: [
    withWorkspace({
      snapshots,
      runs: [
        { ...session, folder: checkouts[WEB] },
        { ...runs[2]!, folder: checkouts[WEB] },
      ],
      setup: () => {
        void checkoutsPreference.set(checkouts)
        const { checkoutsOn, checkOut } = usePrActions()
        void checkOut(checkoutsOn(prs.settingsLayout)[0]!, prs.settingsLayout)
      },
    }),
  ],
})

const pendingComment = { threadKey: null, path: 'src/a.ts', line: 1, body: 'Rename', bodyHtml: '', url: '' }

export const DiscardReview = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [
        ...snapshots,
        {
          ...snapshotOf.rateLimit,
          pendingReview: { id: 'review', comments: ['c1', 'c2'].map(id => ({ ...pendingComment, id })) },
        },
      ],
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      setup: () => usePrCommands().discardPendingReview(),
    }),
  ],
})

export const RemoveDocument = meta.story({
  decorators: [
    withWorkspace({
      setup: () =>
        void useAppDialogs().confirm({
          title: 'Remove this document?',
          description: 'Its 2 unsent comments are deleted with it.',
          confirm: 'Remove',
          color: 'error',
        }),
    }),
  ],
})
