import preview from '../../.storybook/preview'
import { sidebarPr, snapshotOf } from '../../.storybook/fixtures'
import PrSignals from './PrSignals.vue'

const meta = preview.meta({ component: PrSignals })

export const Quiet = meta.story({ args: { item: sidebarPr(snapshotOf.sessionStore, 'mine') } })
export const OpenThreads = meta.story({ args: { item: sidebarPr(snapshotOf.settingsLayout, 'reviewing', 1) } })
export const FailingChecks = meta.story({
  args: { item: sidebarPr(snapshotOf.rateLimit, 'reviewing', 1), checksPopover: true },
})
