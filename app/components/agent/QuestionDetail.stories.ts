import preview from '../../../.storybook/preview'
import {
  API,
  agentWithoutTerminal,
  agents,
  fileTexts,
  mapWithMove,
  moveTexts,
  partQuestion,
  prs,
  questions,
  questionsHistory,
  snapshots,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { agentsPreference, terminalCommandPreference } from '~/composables/preferences/settings'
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
const showing = (conversation: (typeof questions)[keyof typeof questions]) => ({
  args: { conversation },
  decorators: [withWorkspace({ questions: [conversation] })],
})

export const Asking = meta.story(showing(questions.asking))

export const Answered = meta.story(showing(questions.answeredOnThread))

/** With a terminal command set, the session can be continued in a terminal too. */
export const AnsweredWithTerminalCommand = meta.story({
  args: { conversation: questions.answeredOnThread },
  decorators: [
    withWorkspace({
      questions: [questions.answeredOnThread],
      setup: () => void terminalCommandPreference.set('open -na Ghostty --args -e "$RVU_SESSION_COMMAND"'),
    }),
  ],
})

export const Queued = meta.story(showing(questions.queued))

export const StoppedWithoutAnswer = meta.story(showing(questions.stoppedWithoutAnswer))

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
