import preview from '../../.storybook/preview'
import { draftRule } from '@core/domain/commentLinks'
import { WEB, ciBot } from '../../.storybook/fixtures'
import { withWorkspace } from '../../.storybook/workspace'
import { useAppDialogs } from '~/composables/useAppDialogs'
import AddLinkDialog from './AddLinkDialog.vue'

// Made from a bot's comment, as "Add as PR link" on a message makes it.
const comment = {
  actor: ciBot,
  body: '<!-- preview-bot -->\n**Preview deployed** → [web-pr-38.preview.acme.dev](https://web-pr-38.preview.acme.dev)\n\nLinear: [WEB-142](https://linear.app/acme/issue/WEB-142)',
}

const meta = preview.meta({
  component: AddLinkDialog,
  decorators: [
    withWorkspace({
      repos: [WEB],
      setup: () => void (useAppDialogs().linkRuleEdit.value = { draft: draftRule(comment, WEB), ruleId: null }),
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const FromBotComment = meta.story({})
