<script setup lang="ts">
import type { BulkPrState } from '@core/domain/bulkEdit'
import type { StackPr } from '@core/views/stacks'
import { useHotkeys } from '@tanstack/vue-hotkeys'
import { PR_STATE_BADGES } from '~/lib/badges'

// Floats over the bottom of the Stack tab or the Overview while PRs are being picked,
// with one control per change that can be made to all of them.
const props = defineProps<{
  /** The rows shown, which its checkbox selects. PRs in a collapsed stack aren't. */
  shown: StackPr[]
}>()
const { selected, selectedKeys, selecting, busy, setSelecting, selectOnly, setState, requestReviewers, addLabels } =
  usePrSelection()

const count = computed(() => selected.value.length)
const allShown = computed(() => props.shown.length > 0 && props.shown.every(m => selectedKeys.value.has(m.pr.key)))
const checkbox = computed(() => {
  if (allShown.value) return true

  return count.value ? 'indeterminate' : false
})
const toggleAll = () => selectOnly(allShown.value ? [] : props.shown.map(m => m.pr.key))

/** Who can be asked depends on the repo, so asking takes PRs of one repo. */
const repos = computed(() => [...new Set(selected.value.map(m => m.pr.repo))])

const stateItem = (target: BulkPrState, label: string) => ({
  label,
  icon: PR_STATE_BADGES[target].icon,
  ui: { itemLeadingIcon: PR_STATE_BADGES[target].text },
  onSelect: () => void setState(target),
})
/** The bar only adds, so what was set when the picker opened doesn't matter. */
const addPicked = (_before: string[], after: string[]) => addLabels(after)

const stateMenu = [[stateItem('open', 'Ready for review'), stateItem('draft', 'Convert to draft')]]

// Escape leaves selecting, unless something else, such as an open menu, used it. It's
// passed on, since the bar is there whether or not PRs are being picked.
useHotkeys([
  {
    hotkey: 'Escape',
    callback: () => {
      if (selecting.value) setSelecting(false)
    },
    options: { ignoreInputs: true, ignoreDefaultPrevented: true, preventDefault: false, stopPropagation: false },
  },
])
</script>

<template>
  <div
    v-if="selecting"
    class="flex items-center gap-2 rounded-lg border border-default bg-default py-1.5 ps-3 pe-1.5 text-sm shadow-lg"
    role="toolbar"
    aria-label="Change selected PRs"
  >
    <UCheckbox
      :model-value="checkbox"
      :label="`${count} selected`"
      :ui="{ label: 'tabular-nums' }"
      class="me-2"
      @update:model-value="toggleAll"
    />
    <UDropdownMenu :items="stateMenu" :content="{ align: 'start', side: 'top' }" :disabled="!count || busy">
      <UButton variant="soft" color="neutral" label="Status" trailing-icon="i-lucide-chevron-down" :loading="busy" />
    </UDropdownMenu>
    <AppTooltip :text="repos.length > 1 ? 'Pick PRs of one repo to ask for review' : undefined">
      <ReviewerSelect
        :repo="repos[0] ?? ''"
        :chosen="[]"
        :disabled="repos.length !== 1 || busy"
        @apply="requestReviewers"
      />
    </AppTooltip>
    <AppTooltip :text="repos.length > 1 ? 'Pick PRs of one repo to add labels' : undefined">
      <LabelSelect :repo="repos[0] ?? ''" :chosen="[]" :disabled="repos.length !== 1 || busy" @apply="addPicked" />
    </AppTooltip>
    <UButton variant="ghost" color="neutral" label="Done" class="ms-2" @click="setSelecting(false)" />
  </div>
</template>
