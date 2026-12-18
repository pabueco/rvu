<script setup lang="ts">
import { reviewerDetail, type Reviewer } from '@core/domain/reviewers'
import type { MixedPicks } from '~/composables/useMixedPick'
import { REVIEWER_ROW_BADGES } from '~/lib/badges'
import { reviewerGroups, spellLogins, type PickerPerson } from '~/lib/reviewerPicker'
import { searchInputAttrs } from '~/lib/searchInput'

// Picks people to review, searching the repo's mentionable users by login and name.
// Picks are applied together when the menu closes, as on GitHub, so choosing several
// makes one change rather than one per click. What changed is worked out against who
// was asked when it opened. For several PRs, someone asked on only some shows as mixed,
// and can be asked on all of them or taken off all of them. The slot is the
// trigger's face, such as with the review status, and is told whether the menu is open.
const props = defineProps<{
  repo: string
  /** Who's asked now: on the PR, or on any of the PRs it changes. */
  chosen: string[]
  mixed?: MixedPicks
  /** People who can't be asked, such as the PR's author. */
  exclude?: string[]
  /** Who reviewed the PR, offered apart so they're easy to ask again. */
  reviewed?: Reviewer[]
  disabled?: boolean
}>()
const emit = defineEmits<{ apply: [added: string[], removed: string[]] }>()
defineSlots<{ default(props: { open: boolean }): unknown }>()
const { mentionables, loadMentionables } = useWorkspace()
const { picked, start, isMixed, isChanged, hint, changes } = useMixedPick()
const now = useNow(60_000)

watch(
  () => props.repo,
  repo => void loadMentionables(repo),
  { immediate: true },
)

// Logins ignore case, and a request can be spelt otherwise than the user list, so rows go
// by lower case. What they hand back is spelt again as people see it.
const lower = (login: string) => login.toLowerCase()
const mixedByLogin = computed<MixedPicks | undefined>(
  () =>
    props.mixed && {
      total: props.mixed.total,
      partly: Object.fromEntries(Object.entries(props.mixed.partly).map(([login, count]) => [lower(login), count])),
    },
)

const open = ref(false)

/** A person's row, or the heading over past reviewers. */
interface PickerItem {
  type?: 'label'
  value?: string
  label: string
  description?: string
  /** What a past reviewer last said. */
  verdict?: { icon: string; text: string; detail: string }
  mixedIcon?: boolean
  hint?: string | null
  hintClass?: string
}

const groups = computed(() =>
  reviewerGroups({
    users: mentionables.value[props.repo] ?? [],
    chosen: props.chosen,
    reviewed: props.reviewed,
    exclude: props.exclude,
  }),
)

// Who's asked comes first. It goes by who was asked, not who's ticked, so rows don't jump while picking.
// Past reviewers get their own group only when there are some, so otherwise the list is one group as before.
const items = computed((): PickerItem[][] => {
  const { asked, reviewed, others } = groups.value
  if (!reviewed.length) return [[...asked, ...others].map(row)]

  const reviewedGroup: PickerItem[] = [{ type: 'label', label: 'Reviewed' }, ...reviewed.map(row)]
  return [asked.map(row), reviewedGroup, others.map(row)].filter(group => group.length)
})

// Wider with past reviewers, so what they said fits beside their name.
const contentWidth = computed(() => (groups.value.reviewed.length ? 'min-w-80' : 'min-w-64'))

function row(person: PickerPerson): PickerItem {
  return {
    label: person.login,
    value: lower(person.login),
    description: person.name ?? undefined,
    verdict: person.review && verdictNote(person.review),
    ...rowNote(lower(person.login)),
  }
}

/** Beside a past reviewer: what they last said and when, as the list of who reviews says it. */
function verdictNote(review: Reviewer) {
  const { icon, text } = REVIEWER_ROW_BADGES[review.state]
  return { icon, text, detail: reviewerDetail(review, now.value) }
}

/** Beside a row, for several PRs: a minus while it's mixed, and how many ask them or what will change. */
function rowNote(login: string) {
  if (!mixedByLogin.value) return {}
  return {
    mixedIcon: isMixed(login),
    hint: hint(login, mixedByLogin.value),
    hintClass: isChanged(login) ? 'text-highlighted' : 'text-muted',
  }
}

function setOpen(value: boolean) {
  if (value) start(props.chosen.map(lower), mixedByLogin.value)
  open.value = value
  if (!value) {
    const { added, removed } = changes()
    // A past reviewer who isn't mentionable is spelt as they reviewed.
    const users = [...(mentionables.value[props.repo] ?? []), ...groups.value.reviewed].map(u => u.login)
    emit('apply', spellLogins(added, props.chosen, users), spellLogins(removed, props.chosen, users))
  }
}
</script>

<template>
  <!-- The face is drawn whole, so the menu adds no padding, icon or chevron around it. That variant has no focus ring, so it gets the soft buttons' one. -->
  <USelectMenu
    v-model="picked"
    :open="open"
    :items="items"
    value-key="value"
    multiple
    :filter-fields="['label', 'description']"
    :search-input="{ ...searchInputAttrs, placeholder: 'Search people…' }"
    :disabled="disabled"
    variant="none"
    color="neutral"
    class="shrink-0"
    :ui="{ content: contentWidth, base: 'p-0 focus-visible:outline-3 outline-inverted/25', trailing: 'hidden' }"
    @update:open="setOpen"
  >
    <template #default>
      <slot :open="open" />
    </template>
    <template #item-trailing="{ item, ui }">
      <span v-if="item.verdict" class="flex items-center gap-1 text-xs text-muted">
        <UIcon :name="item.verdict.icon" class="size-3.5 shrink-0" :class="item.verdict.text" />
        {{ item.verdict.detail }}
      </span>
      <span v-if="item.hint" class="text-xs tabular-nums" :class="item.hintClass">{{ item.hint }}</span>
      <UIcon v-if="item.mixedIcon" name="i-lucide-minus" :class="ui.itemTrailingIcon()" />
    </template>
    <template #item-leading="{ item }">
      <DetailMessageAvatar :actor="{ login: item.label, kind: 'user' }" size="small" />
    </template>
  </USelectMenu>
</template>
