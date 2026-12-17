<script setup lang="ts">
/**
 * The frame every comment beside code or a document shares: a header that says where the comment
 * stands, and that folds the card to one row, which is then the button that opens it.
 */
const props = defineProps<{
  collapsed: boolean
  selected?: boolean
  /** Dashed as what only the user sees is. */
  dashed?: boolean
}>()
const emit = defineEmits<{ toggle: [] }>()
defineSlots<{
  badges(): unknown
  /** The collapsed row's text, after the badges. */
  summary(): unknown
  /** The open header's buttons, on the right. */
  actions?(): unknown
  default?(): unknown
  /** Below the comment, such as the words it's on. */
  footer?(): unknown
}>()

const ui = computed(() => ({
  root: [
    'w-full overflow-visible',
    props.selected && 'ring-primary',
    props.dashed && 'border border-dashed border-accented ring-0',
  ],
  header: 'p-1.5 sm:px-1.5',
  body: 'p-0 sm:p-0',
  footer: 'px-3 py-2 sm:px-3',
}))
</script>

<template>
  <UCard :ui="ui">
    <template #header>
      <!-- Measured like the open row, so folding moves nothing: as tall as its square chevron
           button, the chevron where that button's sits, and the badges after its padding and gap. -->
      <UButton
        v-if="collapsed"
        icon="i-lucide-chevron-right"
        variant="ghost"
        color="neutral"
        block
        class="h-8 justify-start gap-3 px-1.5 py-0 font-normal"
        :aria-expanded="false"
        @click="emit('toggle')"
      >
        <slot name="badges" />
        <span class="min-w-0 flex-1 truncate text-left text-muted"><slot name="summary" /></span>
      </UButton>
      <div v-else class="flex flex-wrap items-center gap-1.5">
        <UButton
          icon="i-lucide-chevron-down"
          variant="ghost"
          color="neutral"
          aria-label="Collapse"
          :aria-expanded="true"
          @click="emit('toggle')"
        />
        <slot name="badges" />
        <span class="flex-1" />
        <slot name="actions" />
      </div>
    </template>

    <template v-if="!collapsed" #default>
      <slot />
    </template>

    <template v-if="!collapsed && $slots.footer" #footer>
      <slot name="footer" />
    </template>
  </UCard>
</template>
