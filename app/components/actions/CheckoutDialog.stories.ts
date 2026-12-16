import { promptAction } from '@core/testing/builders'
import preview from '../../../.storybook/preview'
import { checkOutAction, checkouts, prs, snapshots } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference, checkoutsPreference } from '~/composables/preferences/settings'
import { useAppDialogs } from '~/composables/useAppDialogs'
import CheckoutDialog from './CheckoutDialog.vue'

const meta = preview.meta({ component: CheckoutDialog, parameters: { layout: 'fullscreen' } })

export const NotCheckedOut = meta.story({
  decorators: [
    withWorkspace({
      snapshots,
      setup: () => {
        void checkoutsPreference.set(checkouts)
        void actionsPreference.set([checkOutAction])
        useAppDialogs().checkoutRequest.value = { pr: prs.settingsLayout, action: promptAction(), options: {} }
      },
    }),
  ],
})
