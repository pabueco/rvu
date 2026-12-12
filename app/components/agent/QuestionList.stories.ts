import preview from '../../../.storybook/preview'
import { API, prs, questions, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useAgentQuestions } from '~/composables/useAgentQuestions'
import QuestionList from './QuestionList.vue'

const meta = preview.meta({
  component: QuestionList,
  decorators: [
    inFrame('w-[360px] h-[600px]'),
    withWorkspace({
      repos: [API],
      snapshots,
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'agent',
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Empty = meta.story()

/** The newest question shows, as the tab opens with it. The answers that came before it are still unread. */
export const WithUnreadAnswer = meta.story({
  decorators: [
    withWorkspace({
      questions: Object.values(questions),
      setup: () => void (useAgentQuestions().selectedId.value = questions.queued.id),
    }),
  ],
})
