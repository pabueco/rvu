import preview from '../../../.storybook/preview'
import { API, fileTexts, prFiles, prFilesHistory, prs, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { usePrFiles } from '~/composables/usePrFiles'
import FileList from './FileList.vue'

const meta = preview.meta({
  component: FileList,
  decorators: [
    inFrame('w-[380px] h-[600px]'),
    withWorkspace({
      repos: [API],
      snapshots,
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'files',
      prFiles,
      files: fileTexts,
      history: prFilesHistory,
      // The picked file outlives a story, so each one picks its own.
      setup: () => usePrFiles().select('server/export.ts'),
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Tree = meta.story({})

export const AllSeen = meta.story({
  decorators: [
    withWorkspace({
      prFiles: {
        ...prFiles,
        viewed: Object.fromEntries(
          prFiles.remote.status === 'ready' ? prFiles.remote.value.map(f => [f.path, 'viewed' as const]) : [],
        ),
      },
    }),
  ],
})

export const Loading = meta.story({
  decorators: [withWorkspace({ prFiles: { ...prFiles, remote: { status: 'loading' } } })],
})

export const Failed = meta.story({
  decorators: [
    withWorkspace({ prFiles: { ...prFiles, remote: { status: 'failed', error: 'GitHub answered 502 Bad Gateway.' } } }),
  ],
})
