<script setup lang="ts">
import type { Action } from '@core/actions/action'
import { ITEM_SECTIONS, itemId, type ItemRef, type ItemSection, type PickableItem } from '@core/actions/items'
import { searchInputAttrs } from '~/lib/searchInput'

// Picks the comments and items an action works on, and can start it with them.
// The tabindexes are for WebKit, as in the Run menu.
const props = defineProps<{ items: PickableItem[]; action: Action }>()
const emit = defineEmits<{ back: []; run: [] }>()
const ticked = defineModel<ItemRef[]>('ticked', { required: true })

const tickedIds = computed({
  get: () => ticked.value.map(itemId),
  set: ids => {
    ticked.value = props.items.map(item => item.ref).filter(ref => ids.includes(itemId(ref)))
  },
})

const entryOf = ({ ref, from, place, preview }: PickableItem) => ({
  id: itemId(ref),
  label: from ? `${from} · ${place}` : place,
  description: preview,
})

const search = ref('')

/** Information is only there to be found, as nothing in it needs the user. */
const shownSections = computed(() =>
  (Object.keys(ITEM_SECTIONS) as ItemSection[]).filter(section => section !== 'information' || search.value !== ''),
)

const groups = computed(() =>
  shownSections.value.map(section => ({
    id: section,
    label: ITEM_SECTIONS[section],
    items: props.items.filter(item => item.section === section).map(entryOf),
  })),
)

/** All of them, where the palette stops at 12. Not written in the template: a new object sends it back to its first entry. */
const fuse = computed(() => ({ resultLimit: props.items.length }))
</script>

<template>
  <div class="flex items-center gap-1 border-b border-default p-1 text-sm">
    <UButton
      icon="i-lucide-arrow-left"
      variant="ghost"
      color="neutral"
      aria-label="Back"
      tabindex="0"
      @click="emit('back')"
    />
    <span class="min-w-0 truncate font-medium text-highlighted" :title="action.name">{{ action.name }}</span>
  </div>

  <UCommandPalette
    v-model="tickedIds"
    v-model:search-term="search"
    multiple
    value-key="id"
    :groups="groups"
    :fuse="fuse"
    :input="searchInputAttrs"
    preserve-group-order
    placeholder="Search comments and items…"
    :ui="{
      label: 'font-medium text-muted',
      itemLabel: 'text-xs',
      itemLabelBase: 'text-muted',
      itemDescription: 'line-clamp-2 whitespace-normal text-default',
      itemTrailing: 'hidden',
    }"
  >
    <template #item-leading="{ item }">
      <!-- Only a picture of the entry's own state, which a click anywhere on it changes. -->
      <UCheckbox :model-value="tickedIds.includes(item.id)" inert />
    </template>

    <template #empty>
      {{ search ? `Nothing matches “${search}”.` : 'No open comments or items.' }}
    </template>

    <template #footer>
      <div class="flex justify-end">
        <UButton label="Run" tabindex="0" @click="emit('run')" />
      </div>
    </template>
  </UCommandPalette>
</template>
