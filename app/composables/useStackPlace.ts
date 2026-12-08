import { stackPosition } from '@core/views/stacks'
import { useWorkspace } from './useWorkspace'

/** On a stack page, the PR's place in the stack tells which PR a thread is on. None for no PR. */
export function useStackPlace(prKey: MaybeRefOrGetter<string | null>) {
  const { selection, selectedStack } = useWorkspace()

  return computed(() => {
    const key = toValue(prKey)
    if (!key || selection.value.kind !== 'stack' || !selectedStack.value) return null

    return stackPosition(selectedStack.value, key)?.place ?? null
  })
}
