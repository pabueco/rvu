<script setup lang="ts">
import type { MixedPicks } from '~/composables/useMixedPick'

// Picks people to review, searching the repo's mentionable users by login and name.
// Picks are applied together when the menu closes, as on GitHub, so choosing several
// makes one change rather than one per click. What changed is worked out against who
// was asked when it opened. For several PRs, someone asked on only some shows as mixed,
// and can be asked on all of them or taken off all of them. The slot replaces the
// trigger's face, such as with the review status, and is told whether the menu is open.
const props = defineProps<{
  repo: string
  /** Who's asked now: on the PR, or on any of the PRs it changes. */
  chosen: string[]
  mixed?: MixedPicks
  /** People who can't be asked, such as the PR's author. */
  exclude?: string[]
  disabled?: boolean
}>()
const emit = defineEmits<{ apply: [added: string[], removed: string[]] }>()
defineSlots<{ default?(props: { open: boolean }): unknown }>()
const { mentionables, loadMentionables } = useWorkspace()
const { picked, start, isMixed, isChanged, hint, changes } = useMixedPick()

watch(
  () => props.repo,
  repo => void loadMentionables(repo),
  { immediate: true },
)

// Logins ignore case, and a request can be spelt otherwise than the user list, so rows
// and what they hand back go by lower case.
const lower = (login: string) => login.toLowerCase()
const mixedByLogin = computed<MixedPicks | undefined>(
  () =>
    props.mixed && {
      total: props.mixed.total,
      partly: Object.fromEntries(Object.entries(props.mixed.partly).map(([login, count]) => [lower(login), count])),
    },
)

const open = ref(false)
const count = computed(() => (open.value ? picked.value : props.chosen).length)

const items = computed(() => {
  const excluded = new Set((props.exclude ?? []).map(login => login.toLowerCase()))
  const users = (mentionables.value[props.repo] ?? []).filter(u => !excluded.has(u.login.toLowerCase()))
  // Someone asked who isn't mentionable, such as a former member, still shows, so they can be taken off.
  const known = new Set(users.map(u => u.login.toLowerCase()))
  const missing = props.chosen.filter(login => !known.has(login.toLowerCase())).map(login => ({ login, name: null }))
  // Who's asked comes first. It goes by who was asked, not who's ticked, so rows don't jump while picking.
  const asked = new Set(props.chosen.map(login => login.toLowerCase()))
  const isAsked = (u: { login: string }) => asked.has(u.login.toLowerCase())
  const all = [...missing, ...users]
  return [...all.filter(isAsked), ...all.filter(u => !isAsked(u))].map(u => ({
    label: u.login,
    value: lower(u.login),
    description: u.name ?? undefined,
    ...rowNote(lower(u.login)),
  }))
})

/** Beside a row, for several PRs: a minus while it's mixed, and how many ask them or what will change. */
function rowNote(login: string) {
  if (!mixedByLogin.value) return { mixedIcon: false, hint: null, hintClass: undefined }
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
    emit('apply', added, removed)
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
    :search-input="{ placeholder: 'Search people…' }"
    :disabled="disabled"
    variant="none"
    color="neutral"
    class="shrink-0"
    :ui="{ content: 'min-w-64', base: 'p-0 focus-visible:outline-3 outline-inverted/25', trailing: 'hidden' }"
    @update:open="setOpen"
  >
    <template #default>
      <!-- A soft button, as the header's face is, so it matches the buttons beside it. -->
      <slot :open="open">
        <UButton
          as="span"
          variant="soft"
          color="neutral"
          icon="i-lucide-user-plus"
          trailing-icon="i-lucide-chevron-down"
          :disabled="disabled"
        >
          Request review
          <UBadge
            v-if="count"
            :label="count"
            variant="soft"
            color="neutral"
            size="sm"
            class="rounded-full bg-accented tabular-nums"
          />
        </UButton>
      </slot>
    </template>
    <template #item-trailing="{ item, ui }">
      <span v-if="item.hint" class="text-xs tabular-nums" :class="item.hintClass">{{ item.hint }}</span>
      <UIcon v-if="item.mixedIcon" name="i-lucide-minus" :class="ui.itemTrailingIcon()" />
    </template>
    <template #item-leading="{ item }">
      <DetailMessageAvatar :actor="{ login: item.value, kind: 'user' }" size="small" />
    </template>
  </USelectMenu>
</template>
