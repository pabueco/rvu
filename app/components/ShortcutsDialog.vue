<script setup lang="ts">
import { EDITOR_SHORTCUTS, SHORTCUTS, type ShortcutKeys as Keys, type SideKey } from '~/lib/shortcuts'

const open = defineModel<boolean>('open', { required: true })

const groups = computed(() => {
  const byGroup = new Map<string, { label: string; keys: Keys; alsoKeys?: SideKey[] }[]>()
  for (const { group, label, keys, sideKeys } of SHORTCUTS) {
    const row = { label, keys: keys as Keys, alsoKeys: sideKeys?.keys }
    const rows = byGroup.get(group)
    if (rows) rows.push(row)
    else byGroup.set(group, [row])
  }
  byGroup.set('Editor', EDITOR_SHORTCUTS)
  return [...byGroup].map(([name, rows]) => ({ name, rows }))
})
</script>

<template>
  <UModal
    v-model:open="open"
    title="Keyboard shortcuts"
    description="For keys with “then”, press them one after the other. Single keys are off while you’re typing, and in a terminal every key goes to the program. The arrow keys act on the side you’re on: → goes into a thread, diff or document, where they scroll it, and ← comes back to the list."
    :ui="{ content: 'sm:max-w-3xl' }"
  >
    <template #body>
      <div class="columns-1 sm:columns-2 gap-8 space-y-5">
        <section v-for="group in groups" :key="group.name" class="break-inside-avoid space-y-1.5">
          <h3 class="text-sm font-semibold text-highlighted">
            {{ group.name }}
          </h3>
          <div
            v-for="row in group.rows"
            :key="row.label"
            class="flex items-center justify-between gap-4 text-sm text-default"
          >
            <span>{{ row.label }}</span>
            <span class="shrink-0 inline-flex items-center gap-1 text-xs text-dimmed">
              <ShortcutKeys :keys="row.keys" />
              <template v-for="also in row.alsoKeys" :key="also"> or <ShortcutKeys :keys="also" /> </template>
            </span>
          </div>
        </section>
      </div>
    </template>
  </UModal>
</template>
