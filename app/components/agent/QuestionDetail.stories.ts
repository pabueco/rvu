import preview from '../../../.storybook/preview'
import type { Conversation } from '@core/agents/conversation'
import {
  API,
  agentWithoutTerminal,
  agents,
  fileTexts,
  mapWithMove,
  moveTexts,
  openInTerminalQuestion,
  partQuestion,
  prs,
  questions,
  questionsHistory,
  snapshots,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { agentsPreference } from '~/composables/preferences/settings'
import QuestionDetail from './QuestionDetail.vue'

const meta = preview.meta({
  component: QuestionDetail,
  decorators: [
    inFrame('w-[900px] h-[760px]'),
    withWorkspace({
      repos: [API],
      snapshots,
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'agent',
      history: questionsHistory,
      files: fileTexts,
      setup: () => void agentsPreference.set(agents),
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

/** Each story shows one of the PR's questions, seeded as Agent › Questions has it. */
const showing = (conversation: Conversation) => ({
  args: { conversation },
  decorators: [withWorkspace({ questions: [conversation] })],
})

export const Asking = meta.story(showing(questions.asking))

/** Its agent has a command to continue in a terminal, so its session can go on there. */
export const Answered = meta.story(showing(questions.answeredOnThread))

export const Queued = meta.story(showing(questions.queued))

export const StoppedWithoutAnswer = meta.story(showing(questions.stoppedWithoutAnswer))

export const OpenInTerminal = meta.story(showing(openInTerminalQuestion))

export const WithoutTerminalCommand = meta.story({
  args: { conversation: questions.answeredOnLines },
  decorators: [
    withWorkspace({
      questions: [questions.answeredOnLines],
      setup: () => void agentsPreference.set([agentWithoutTerminal]),
    }),
  ],
})

/** A question about Breakdown's moved helpers, whose map is the one shown, so it opens there. */
export const AboutAPart = meta.story({
  args: { conversation: partQuestion },
  decorators: [
    withWorkspace({ questions: [partQuestion], reviews: [mapWithMove], files: { ...fileTexts, ...moveTexts } }),
  ],
})
