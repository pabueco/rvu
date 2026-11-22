<script setup lang="ts">
import type { TabsProps } from "@nuxt/ui";
import {
  ROLE_FILTERS,
  type RoleCounts,
  type RoleFilter,
} from "@core/views/roleFilter";
import type { ShortcutId } from "~/shortcuts";

// All, Mine or Reviewing, as the app's segmented control, wherever a list can be narrowed
// by the viewer's role: the Dashboard, the filterable folders and the menu bar's panel.
defineProps<{
  modelValue: RoleFilter;
  counts: RoleCounts;
  /** Shows the keys in tooltips, where the shortcuts work. The menu bar's panel has none. */
  keyed?: boolean;
  size?: TabsProps["size"];
}>();
const emit = defineEmits<{ "update:modelValue": [filter: RoleFilter] }>();

const SHORTCUTS: Record<RoleFilter, ShortcutId> = {
  all: "filterAll",
  mine: "filterMine",
  reviewing: "filterReviewing",
};

/** The tabs hand back a plain string, so it's matched against the filters. */
function pick(value: string | number) {
  const option = ROLE_FILTERS.find((o) => o.value === value);
  if (option) emit("update:modelValue", option.value);
}
</script>

<template>
  <UTabs
    :model-value="modelValue"
    :items="ROLE_FILTERS"
    :content="false"
    variant="pill"
    color="neutral"
    :size="size ?? 'xs'"
    :ui="{ list: 'w-auto' }"
    aria-label="Filter by your role on the PR"
    @update:model-value="pick"
  >
    <template #default="{ item }">
      <AppTooltip :shortcut="keyed ? SHORTCUTS[item.value] : undefined">
        <span>{{ item.label }}</span>
      </AppTooltip>
    </template>
    <!-- Hidden in a narrow header, which is a container query on whoever holds this. -->
    <template #trailing="{ item }">
      <span
        v-if="counts[item.value]"
        class="font-normal text-neutral-500 @max-[300px]:hidden ml-0.5"
        >{{ counts[item.value] }}</span
      >
    </template>
  </UTabs>
</template>
