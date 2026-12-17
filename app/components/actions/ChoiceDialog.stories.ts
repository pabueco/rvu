import preview from '../../../.storybook/preview'
import { withWorkspace } from '../../../.storybook/workspace'
import { useAppDialogs, type Choice } from '~/composables/useAppDialogs'
import ChoiceDialog from './ChoiceDialog.vue'

const meta = preview.meta({ component: ChoiceDialog, parameters: { layout: 'fullscreen' } })

const asks = (title: string, description: string, choices: Omit<Choice<null>, 'value'>[]) => [
  withWorkspace({
    setup: () =>
      void useAppDialogs().choose({
        title,
        description,
        choices: choices.map(choice => ({ ...choice, value: null })),
      }),
  }),
]

const FOLDER = 'i-lucide-folder'
const ownCopy = { label: 'rvu’s own copy', icon: 'i-lucide-folder-git-2' }

export const CheckOutFirst = meta.story({
  decorators: asks('Check out #118 first', '“Address comments” starts when that’s done.', [
    { label: 'Main checkout', icon: FOLDER, folder: 'web' },
    { label: 'New worktree', icon: FOLDER, folder: 'web-118' },
    { label: 'Check out with Claude', icon: 'i-lucide-bot' },
  ]),
})

export const SeveralFolders = meta.story({
  decorators: asks('Where should Review run?', '#118 is checked out in 2 folders.', [
    { label: 'web-settings', icon: FOLDER, note: 'newest commit' },
    { label: 'web-temp', icon: FOLDER, note: '2 commits behind' },
    ownCopy,
  ]),
})

export const FolderBehind = meta.story({
  decorators: asks('Where should Review run?', 'The folder #118 is checked out in misses pushed commits.', [
    { label: 'web-settings', icon: FOLDER, note: 'not at the newest commit' },
    ownCopy,
  ]),
})
