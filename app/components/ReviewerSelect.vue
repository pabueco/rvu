<script setup lang="ts">
import type { SelectMenuProps } from '@nuxt/ui'

// Picks people to review, searching the repo's mentionable users by login and name.
// Picks are applied together when the menu closes, as on GitHub, so choosing several
// makes one change rather than one per click.
const props = defineProps<{
  repo: string
  size?: SelectMenuProps['size']
  /** Who's asked now. */
  chosen: string[]
  /** People who can't be asked, such as the PR's author. */
  exclude?: string[]
  disabled?: boolean
  /** Only the chevron, for when what's beside it already says who reviews. */
  chevronOnly?: boolean
}>()
const emit = defineEmits<{ apply: [logins: string[]] }>()
const { mentionables, loadMentionables } = useWorkspace()

// The menu sets its chevron apart and leaves room for it, so on its own it needs a square
// the size of a small square button, with the chevron centered in it. It takes a button's
// colors too, since a soft menu is half see-through and would sit darker beside a badge.
const CHEVRON_ONLY = { base: 'size-7 p-0 bg-elevated hover:bg-accented/75', trailing: 'pe-1.5' }

watch(
  () => props.repo,
  repo => void loadMentionables(repo),
  { immediate: true },
)

const open = ref(false)
/** Who's ticked while the menu is open. It starts from who's asked, which a sync can't change under the picker. */
const picked = ref<string[]>([])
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
    value: u.login,
    description: u.name ?? undefined,
  }))
})

function setOpen(value: boolean) {
  if (value) picked.value = [...props.chosen]
  open.value = value
  if (!value) emit('apply', picked.value)
}
</script>

<template>
  <USelectMenu
    v-model="picked"
    :open="open"
    :items="items"
    value-key="value"
    multiple
    :filter-fields="['label', 'description']"
    :search-input="{ placeholder: 'Search people…' }"
    :disabled="disabled"
    :icon="chevronOnly ? undefined : 'i-lucide-user-plus'"
    :size="size"
    variant="soft"
    color="neutral"
    class="shrink-0"
    :aria-label="chevronOnly ? 'Reviewers' : undefined"
    :ui="{ content: 'min-w-64', ...(chevronOnly ? CHEVRON_ONLY : {}) }"
    @update:open="setOpen"
  >
    <template #default>
      <!-- A slot that renders nothing counts as empty, and the menu then lists the picks. -->
      <span v-if="chevronOnly" />
      <template v-else>{{ count ? `Reviewers · ${count}` : 'Request review' }}</template>
    </template>
    <template #item-leading="{ item }">
      <DetailMessageAvatar :actor="{ login: item.value, kind: 'user' }" size="small" />
    </template>
  </USelectMenu>
</template>
