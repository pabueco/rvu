<script setup lang="ts">
import { selectionTally, type BulkPrState } from '@core/domain/bulkEdit'
import { openReviewRequests } from '@core/domain/reviewers'
import type { Label, PullSnapshot } from '@core/domain/types'
import type { StackPr } from '@core/views/stacks'
import { useHotkeys } from '@tanstack/vue-hotkeys'
import { PR_STATE_BADGES } from '~/lib/badges'

// Floats over the bottom of the Stack tab or the Overview while PRs are being picked,
// with one control per change that can be made to all of them. The pickers' faces show
// the reviewers and labels the picked PRs have, faded where only some have them.
const props = defineProps<{
  /** The rows shown, which its checkbox selects. PRs in a collapsed stack aren't. */
  shown: StackPr[]
}>()
const { selected, selectedKeys, selecting, setSelecting, selectOnly, setState, changeReviewers, changeLabels } =
  usePrSelection()
const { snapshots } = useWorkspace()

/** Faces and dots shown before the rest become a count. */
const MAX_FACES = 3
const MAX_DOTS = 4
const PARTLY = 'opacity-40'

const count = computed(() => selected.value.length)
const allShown = computed(() => props.shown.length > 0 && props.shown.every(m => selectedKeys.value.has(m.pr.key)))
const checkbox = computed(() => {
  if (allShown.value) return true

  return count.value ? 'indeterminate' : false
})
const toggleAll = () => selectOnly(allShown.value ? [] : props.shown.map(m => m.pr.key))

/** Who can be asked depends on the repo, so asking takes PRs of one repo. */
const repos = computed(() => [...new Set(selected.value.map(m => m.pr.repo))])

/** People whose request is still open, in lower case as the picker goes by. A PR not read yet asks nobody. */
const userRequests = (snapshot: PullSnapshot | undefined) =>
  snapshot ? openReviewRequests(snapshot).flatMap(r => (r.kind === 'user' ? [r.login.toLowerCase()] : [])) : []

const reviewerTally = computed(() =>
  selectionTally(selected.value.map(m => userRequests(snapshots.value.get(m.pr.key)))),
)
const reviewerFaces = computed(() =>
  reviewerTally.value.any.slice(0, MAX_FACES).map(login => ({
    login,
    actor: { login, kind: 'user' as const },
    class: login in reviewerTally.value.partly ? PARTLY : undefined,
  })),
)
const moreReviewers = computed(() => reviewerTally.value.any.length - reviewerFaces.value.length)

const labelTally = computed(() => selectionTally(selected.value.map(m => m.pr.labels.map(label => label.id))))
/** Each label on any picked PR once, in the order first seen. */
const labelsOnAny = computed(() => {
  const byId = new Map<string, Label>()
  for (const label of selected.value.flatMap(m => m.pr.labels)) if (!byId.has(label.id)) byId.set(label.id, label)
  return [...byId.values()]
})
const labelDots = computed(() =>
  labelsOnAny.value.slice(0, MAX_DOTS).map(label => ({
    label,
    class: label.id in labelTally.value.partly ? PARTLY : undefined,
  })),
)
const moreLabels = computed(() => labelsOnAny.value.length - labelDots.value.length)

const stateItem = (target: BulkPrState, label: string) => ({
  label,
  icon: PR_STATE_BADGES[target].icon,
  ui: { itemLeadingIcon: PR_STATE_BADGES[target].text },
  onSelect: () => void setState(target),
})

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
    <UDropdownMenu :items="stateMenu" :content="{ align: 'start', side: 'top' }" :disabled="!count">
      <UButton variant="soft" color="neutral" label="Status" trailing-icon="i-lucide-chevron-down" />
    </UDropdownMenu>
    <AppTooltip :text="repos.length > 1 ? 'Pick PRs of one repo to ask for review' : undefined">
      <ReviewerSelect
        :repo="repos[0] ?? ''"
        :chosen="reviewerTally.any"
        :mixed="reviewerTally"
        :disabled="repos.length !== 1"
        @apply="changeReviewers"
      >
        <UButton
          as="span"
          variant="soft"
          color="neutral"
          icon="i-lucide-user-plus"
          trailing-icon="i-lucide-chevron-down"
          :disabled="repos.length !== 1"
        >
          Reviewers
          <span v-if="reviewerFaces.length" class="flex items-center gap-0.5">
            <DetailMessageAvatar
              v-for="face in reviewerFaces"
              :key="face.login"
              :actor="face.actor"
              size="small"
              :class="face.class"
            />
            <span v-if="moreReviewers" class="ms-0.5 text-muted tabular-nums">+{{ moreReviewers }}</span>
          </span>
        </UButton>
      </ReviewerSelect>
    </AppTooltip>
    <AppTooltip :text="repos.length > 1 ? 'Pick PRs of one repo to add labels' : undefined">
      <LabelSelect
        :repo="repos[0] ?? ''"
        :chosen="labelsOnAny"
        :mixed="labelTally"
        :disabled="repos.length !== 1"
        @apply="changeLabels"
      >
        <UButton
          as="span"
          variant="soft"
          color="neutral"
          icon="i-lucide-tag"
          trailing-icon="i-lucide-chevron-down"
          :disabled="repos.length !== 1"
        >
          Labels
          <span v-if="labelDots.length" class="flex items-center gap-0.5">
            <LabelDot v-for="dot in labelDots" :key="dot.label.id" :color="dot.label.color" :class="dot.class" />
            <span v-if="moreLabels" class="ms-0.5 text-muted tabular-nums">+{{ moreLabels }}</span>
          </span>
        </UButton>
      </LabelSelect>
    </AppTooltip>
    <UButton variant="ghost" color="neutral" label="Done" class="ms-2" @click="setSelecting(false)" />
  </div>
</template>
