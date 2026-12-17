import { INPUT_VARIABLES, PR_VARIABLES } from '@core/actions/env'
import { AGENT_VARIABLES } from '@core/agents/variables'
import { h, ref } from 'vue'
import { userEvent, within } from 'storybook/test'
import preview from '../../.storybook/preview'
import { snapshots } from '../../.storybook/fixtures'
import { withWorkspace } from '../../.storybook/workspace'
import CommandField from './CommandField.vue'

// Keeps its own text, so a variable goes into the command as in the app.
const meta = preview.meta({
  component: CommandField,
  decorators: [withWorkspace({ snapshots })],
  args: {
    modelValue: '',
    label: 'Command',
    variables: [...PR_VARIABLES, ...INPUT_VARIABLES],
    rows: 3,
    maxrows: 10,
    placeholder: 'CI=1 pnpm test',
    help: 'Runs with your shell in the folder the PR is checked out in.',
  },
  render: args => ({
    setup() {
      const command = ref(args.modelValue)
      return () =>
        h('div', { class: 'w-[34rem] p-6' }, [
          h(CommandField, {
            ...args,
            modelValue: command.value,
            'onUpdate:modelValue': (next: string) => (command.value = next),
          }),
        ])
    },
  }),
})

const openVariables = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Variables' }))
}

export const Empty = meta.story()

/** The PR's own variables show the values they'd have. */
export const VariablesOpen = meta.story({ play: openVariables })

/** An agent's command to continue a session, whose variables are filled in when it's copied. */
export const FilledInWhenCopied = meta.story({
  args: {
    modelValue: 'claude --resume "$RVU_SESSION_ID"',
    label: 'Continue · optional',
    variables: AGENT_VARIABLES,
    filledIn: 'Filled in as text when you copy a session’s command',
    rows: 2,
    maxrows: 6,
    placeholder: undefined,
    help: 'Continues the conversation, for Copy session command and Continue in terminal.',
  },
  play: openVariables,
})
