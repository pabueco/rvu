import preview from '../../.storybook/preview'
import { API, WEB, activitySnapshots, mergedToday, prs } from '../../.storybook/fixtures'
import { withWorkspace } from '../../.storybook/workspace'
import StatusGlyph from './StatusGlyph.vue'

// A PR's glyph comes from its progress, as the sidebar has it, so the PRs are Activity's: #42 open
// with changes asked for, #40 merged.
const meta = preview.meta({
  component: StatusGlyph,
  decorators: [withWorkspace({ repos: [WEB, API], snapshots: activitySnapshots })],
})

export const OpenPr = meta.story({ args: { subject: { kind: 'pr', prKey: prs.refreshTokens.key } } })

export const MergedPr = meta.story({ args: { subject: { kind: 'pr', prKey: mergedToday.key } } })

export const Stack = meta.story({ args: { subject: { kind: 'stack', tone: 'action' } } })

/** In a page's bar, beside crumbs' icons. */
export const MergedPrInABar = meta.story({ args: { subject: { kind: 'pr', prKey: mergedToday.key }, size: 'md' } })
