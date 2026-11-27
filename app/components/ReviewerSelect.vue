<script setup lang="ts">
// Picks people to review, searching the repo's mentionable users by login and name.
// Picks are applied together when the menu closes, as on GitHub, so choosing several
// makes one change rather than one per click. The slot replaces the trigger's face,
// such as with the review status, and is told whether the menu is open.
const props = defineProps<{
  repo: string
  /** Who's asked now. */
  chosen: string[]
  /** People who can't be asked, such as the PR's author. */
  exclude?: string[]
  disabled?: boolean
}>()
const emit = defineEmits<{ apply: [logins: string[]] }>()
defineSlots<{ default?(props: { open: boolean }): unknown }>()
const { mentionables, loadMentionables } = useWorkspace()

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
    <template #item-leading="{ item }">
      <DetailMessageAvatar :actor="{ login: item.value, kind: 'user' }" size="small" />
    </template>
  </USelectMenu>
</template>
