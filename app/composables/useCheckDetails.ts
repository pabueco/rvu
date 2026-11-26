import type { CheckDetail, CheckSummary } from '@core/domain/types'
import { services } from './workspace/services'

/** By run ids. A finished run doesn't change, and running it again gives it a new id. */
const loaded = new Map<string, Promise<Record<string, CheckDetail>>>()

/** Empty if it couldn't be loaded, which is left for the next look to retry. */
function detailsOf(ids: string[]): Promise<Record<string, CheckDetail>> {
  const key = ids.join()
  let details = loaded.get(key)
  if (!details) {
    details = services().host.fetchCheckDetails(ids)
    loaded.set(key, details)
  }
  return details.catch(() => {
    loaded.delete(key)
    return {}
  })
}

/** What went wrong in the failed checks. Only read when someone looks, since it's costly per check. */
export function useCheckDetails() {
  const details = shallowRef<Record<string, CheckDetail>>({})

  async function load(checks: CheckSummary) {
    const ids = (checks.items ?? []).flatMap(check => (check.kind === 'failed' && check.id ? [check.id] : []))
    if (ids.length) details.value = { ...details.value, ...(await detailsOf(ids)) }
  }

  return { details, load }
}
