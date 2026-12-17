import preview from '../../../.storybook/preview'
import { API, linkedCommit } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import Commit from './Commit.vue'

const meta = preview.meta({
  component: Commit,
  decorators: [inFrame('w-[30rem] text-sm')],
  args: { repo: API, commit: linkedCommit },
})

export const WithBody = meta.story()

/** Written with an email no account has, so only the author's name is known. */
export const HeadlineOnly = meta.story({ args: { commit: { ...linkedCommit, body: '', author: null } } })
