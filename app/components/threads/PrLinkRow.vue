<script setup lang="ts">
import type { ContextMenuItem } from '@nuxt/ui'
import type { PrLink } from '@core/domain/commentLinks'
import { openExternal } from '~/platform/tauri'

defineProps<{
  link: PrLink
  icon: string
  menu: ContextMenuItem[][]
  /** The group's name, for a link shown on its own whose label doesn't say it. */
  group?: string
}>()
</script>

<template>
  <UContextMenu :items="menu">
    <button
      type="button"
      class="group/link w-full flex items-center gap-1.5 rounded-md border border-transparent px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-elevated/50"
      :title="link.url"
      @click="openExternal(link.url)"
    >
      <UIcon :name="icon" class="size-3.5 shrink-0 text-muted" />
      <span class="min-w-0 truncate font-medium text-default">{{ link.label }}</span>
      <span v-if="group" class="shrink-0 text-muted">{{ group }}</span>
      <span class="flex-1" />
      <UIcon name="i-lucide-arrow-up-right" class="size-3.5 shrink-0 text-dimmed group-hover/link:text-default" />
    </button>
  </UContextMenu>
</template>
