<script setup lang="ts">
import { sameLogin } from '@core/domain/threadState'
import type { Actor } from '@core/domain/types'
import type { PeopleFilter } from '@core/views/activity'
import { searchInputAttrs } from '~/lib/searchInput'

// Who did it: one person, everyone else, or agents and bots, grouped as the Files tab's
// Comments menu groups them, each with how much they did in the days shown.
const { viewer } = useWorkspace()
const { page } = useActivityPage()
const { activityPeople, setActivityPeople } = usePreferences()

interface PeopleItem {
  label: string
  /** Reka's select compares by this. */
  value: string
  filter: PeopleFilter
  count: number
  actor?: Actor
  icon?: string
}

const keyOf = (filter: PeopleFilter) =>
  filter.kind === 'person' ? `person:${filter.login.toLowerCase()}` : filter.kind

const person = (label: string, actor: Actor, count: number): PeopleItem => {
  const filter: PeopleFilter = { kind: 'person', login: actor.login }
  return { label, value: keyOf(filter), filter, count, actor }
}

/** The people listed, and the one picked though they did nothing in the days shown, so the pick still shows. */
const others = computed(() => {
  const listed = page.value.people.people.map(({ actor, count }) => person(actor.login, actor, count))
  const filter = activityPeople.value
  if (filter?.kind !== 'person') return listed

  const isListed = listed.some(item => item.value === keyOf(filter))
  const isViewer = sameLogin(filter.login, viewer.value?.login ?? '')
  if (isListed || isViewer) return listed

  return [...listed, person(filter.login, { login: filter.login, kind: 'user' }, 0)]
})

const groups = computed<PeopleItem[][]>(() => {
  const counts = page.value.people
  const me = viewer.value
  const you = me ? [person('You', { login: me.login, kind: 'user' }, counts.viewer)] : []
  return [
    [...you, ...others.value],
    [
      {
        label: 'People',
        value: 'people',
        filter: { kind: 'people' },
        count: counts.peopleTotal,
        icon: 'i-lucide-users',
      },
      {
        label: 'Agents & bots',
        value: 'bots',
        filter: { kind: 'bots' },
        count: counts.botsTotal,
        icon: 'i-lucide-bot',
      },
    ],
  ]
})

const picked = computed(() => {
  const filter = activityPeople.value
  return filter ? (groups.value.flat().find(item => item.value === keyOf(filter)) ?? null) : null
})

function pick(value: string | null | undefined) {
  const item = groups.value.flat().find(candidate => candidate.value === value)
  void setActivityPeople(item?.filter ?? null)
}
</script>

<template>
  <USelectMenu
    :model-value="picked?.value"
    :items="groups"
    value-key="value"
    :search-input="{ ...searchInputAttrs, placeholder: 'Search people…' }"
    clear
    placeholder="Everyone"
    variant="ghost"
    :ui="{ base: 'text-muted', placeholder: 'text-muted', content: 'min-w-64' }"
    aria-label="People"
    @update:model-value="pick"
  >
    <template #leading>
      <DetailMessageAvatar v-if="picked?.actor" :actor="picked.actor" size="row" />
      <UIcon v-else :name="picked?.icon ?? 'i-lucide-users'" class="size-5 text-dimmed" />
    </template>
    <template #item-leading="{ item }">
      <DetailMessageAvatar v-if="item.actor" :actor="item.actor" size="row" />
      <UIcon v-else-if="item.icon" :name="item.icon" class="size-5 shrink-0 text-dimmed" />
    </template>
    <template #item-trailing="{ item }">
      <span class="text-dimmed tabular-nums">{{ item.count }}</span>
    </template>
  </USelectMenu>
</template>
