import { defaultTitleParser } from '@core/domain/prTitle'
import type { PrRole } from '@core/domain/roles'
import type { PullSnapshot } from '@core/domain/types'
import { toSidebarPr, type SidebarPr } from '@core/views/sidebar'
import { viewer } from './people'

/** A PR as PR lists show it, through the same view code the sidebar uses. */
export function sidebarPr(snapshot: PullSnapshot, role: PrRole, needsYou = 0): SidebarPr {
  return toSidebarPr(snapshot, {
    viewer,
    role,
    needsYou,
    titleParser: defaultTitleParser,
    reviewBots: [],
    requireAllApprovals: false,
  })
}
