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
}>()
const emit = defineEmits<{ apply: [logins: string[]] }>()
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
  return [...missing, ...users].map(u => ({ label: u.login, value: u.login, description: u.name ?? undefined }))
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
    icon="i-lucide-user-plus"
    :size="size"
    variant="soft"
    color="neutral"
    class="shrink-0"
    :ui="{ content: 'min-w-64' }"
    @update:open="setOpen"
  >
    <template #default>
      {{ count ? `Reviewers · ${count}` : 'Request review' }}
    </template>
    <template #item-leading="{ item }">
      <DetailMessageAvatar :actor="{ login: item.value, kind: 'user' }" small />
    </template>
  </USelectMenu>
</template>
