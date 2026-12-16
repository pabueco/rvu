import preview from '../../.storybook/preview'
import { prs, snapshotOf, snapshots } from '../../.storybook/fixtures'
import { withWorkspace } from '../../.storybook/workspace'
import { useAppDialogs, type ConfirmRequest } from '~/composables/useAppDialogs'
import { usePrCommands } from '~/composables/usePrCommands'
import ConfirmDialog from './ConfirmDialog.vue'

const meta = preview.meta({ component: ConfirmDialog, parameters: { layout: 'fullscreen' } })

const asking = (question: Omit<ConfirmRequest, 'answer'>) =>
  withWorkspace({ setup: () => void useAppDialogs().confirm(question) })

export const SwitchBranch = meta.story({
  decorators: [
    asking({
      title: 'Switch the branch in web?',
      description: 'Still going in that folder:',
      details: ['Address comments on #118', 'Dev server on #121'],
      confirm: 'Switch',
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
    asking({
      title: 'Remove this document?',
      description: 'Its 2 unsent comments are deleted with it.',
      confirm: 'Remove',
      color: 'error',
    }),
  ],
})
