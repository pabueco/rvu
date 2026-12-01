import preview from '../../../.storybook/preview'
import { runs } from '../../../.storybook/fixtures'
import RunCard from './RunCard.vue'

const [succeeded, failed, running] = runs

const meta = preview.meta({ component: RunCard, args: { now: Date.now(), selected: false } })

export const Succeeded = meta.story({ args: { run: succeeded! } })
export const Failed = meta.story({ args: { run: failed! } })
export const Running = meta.story({ args: { run: running! } })
export const Selected = meta.story({ args: { run: failed!, selected: true } })
