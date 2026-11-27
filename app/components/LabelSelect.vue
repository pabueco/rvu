<script setup lang="ts">
import type { Label } from '@core/domain/types'
import { pickerLabels } from '~/lib/labelPicker'

// Picks a repo's labels, searching their names and descriptions. Picks are applied
// together when the menu closes, as on GitHub, so ticking several makes one change. It
// hands back the labels set when it opened along with the ones picked, so what changed
// is worked out against what the user saw, not against what a sync brought in since.
// The slot replaces the trigger's face, and is told whether the menu is open.
const props = defineProps<{
  repo: string
  /** The labels set now. */
  chosen: Label[]
  disabled?: boolean
}>()
const emit = defineEmits<{ apply: [before: string[], after: string[]] }>()
defineSlots<{ default?(props: { open: boolean }): unknown }>()
const { repoLabels, loadRepoLabels } = useWorkspace()

const open = ref(false)
/** The labels set when the menu opened, which a sync can't change under it. */
const opened = shallowRef<Label[]>([])
const picked = ref<string[]>([])

const items = computed(() =>
  pickerLabels(opened.value, repoLabels.value[props.repo]).map(label => ({
    label: label.name,
    value: label.id,
    description: label.description ?? undefined,
    color: label.color,
  })),
)

function setOpen(value: boolean) {
  if (value) {
    opened.value = props.chosen
    picked.value = props.chosen.map(label => label.id)
    void loadRepoLabels(props.repo)
  }
  open.value = value
  if (!value)
    emit(
      'apply',
      opened.value.map(label => label.id),
      picked.value,
    )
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
    :search-input="{ placeholder: 'Search labels…' }"
    :disabled="disabled"
    variant="none"
    color="neutral"
    class="shrink-0"
    :ui="{ content: 'min-w-64', base: 'p-0 focus-visible:outline-3 outline-inverted/25', trailing: 'hidden' }"
    @update:open="setOpen"
  >
    <template #default>
      <slot :open="open">
        <UButton
          as="span"
          variant="soft"
          color="neutral"
          icon="i-lucide-tag"
          trailing-icon="i-lucide-chevron-down"
          :disabled="disabled"
        >
          Add labels
          <UBadge
            v-if="open && picked.length"
            :label="picked.length"
            variant="soft"
            color="neutral"
            size="sm"
            class="rounded-full bg-accented tabular-nums"
          />
        </UButton>
      </slot>
    </template>
    <template #item-leading="{ item }">
      <!-- Items line up at their top, so this centres it on the name rather than the name and description. -->
      <LabelDot :color="item.color" class="mt-1.5" />
    </template>
  </USelectMenu>
</template>
