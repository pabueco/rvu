<script setup lang="ts">
import { CHECK_FAILURE_LABELS, checkSections, checksBreakdown } from '@core/domain/prStatus'
import type { CheckItem, CheckKind, CheckSummary } from '@core/domain/types'
import { collapseKeys } from '@core/views/collapseKeys'
import { CHECK_BADGES } from '~/lib/badges'
import { HOVER_POPOVER } from '~/lib/hoverPopover'
import { openExternal } from '~/platform/tauri'

// A PR's checks on hover, failing first with what went wrong, each opening its run.
// The slot is what's hovered.
const props = defineProps<{ checks: CheckSummary; prUrl: string }>()

const { details, load } = useCheckDetails()

const sections = computed(() => checkSections(props.checks))

// There can be dozens of these, and they rarely need a look.
const COLLAPSED_BY_DEFAULT: Record<CheckKind, boolean> = {
  failed: false,
  cancelled: false,
  running: false,
  waiting: false,
  passed: true,
  skipped: true,
}
const { isCollapsed, toggle } = useCollapsed()
const collapsed = (kind: CheckKind) => isCollapsed(collapseKeys.checks(kind), COLLAPSED_BY_DEFAULT[kind])

const detailOf = (check: CheckItem) => (check.id ? details.value[check.id] : undefined)
const openCheck = (check: CheckItem) => void openExternal(check.url ?? `${props.prUrl}/checks`)
</script>

<template>
  <UPopover v-bind="HOVER_POPOVER" :content="{ align: 'start' }" @update:open="(open: boolean) => open && load(checks)">
    <slot />
    <template #content>
      <div class="w-md max-w-full text-sm">
        <!-- A summary cached before it held the checks has only its counts. -->
        <p v-if="!sections.length" class="px-3 py-2 whitespace-pre-line text-muted">
          {{ checksBreakdown(checks) }}
        </p>
        <div v-else class="max-h-96 overflow-y-auto p-1">
          <section v-for="section in sections" :key="section.kind">
            <CollapseHeader
              :collapsed="collapsed(section.kind)"
              @toggle="toggle(collapseKeys.checks(section.kind), COLLAPSED_BY_DEFAULT[section.kind])"
            >
              <span class="font-medium">{{ section.label }}</span>
              <span class="text-muted">{{ section.checks.length }}</span>
            </CollapseHeader>
            <ul v-if="!collapsed(section.kind)">
              <li v-for="check in section.checks" :key="check.id ?? check.name">
                <button
                  type="button"
                  class="w-full rounded-sm px-2 py-1 text-start transition-colors hover:bg-elevated"
                  :title="check.name"
                  @click="openCheck(check)"
                >
                  <span class="flex items-center gap-1.5">
                    <UIcon
                      :name="CHECK_BADGES[check.kind].icon"
                      class="size-4 shrink-0"
                      :class="CHECK_BADGES[check.kind].text"
                    />
                    <span class="min-w-0 flex-1 truncate">{{ check.name }}</span>
                    <span v-if="check.failure" class="shrink-0 text-error">{{
                      CHECK_FAILURE_LABELS[check.failure]
                    }}</span>
                  </span>
                  <span v-if="detailOf(check)?.failedStep" class="block truncate ps-5.5 text-muted">
                    Failed at: {{ detailOf(check)!.failedStep }}
                  </span>
                  <span
                    v-if="detailOf(check)?.message"
                    class="block truncate ps-5.5 font-mono text-xs text-muted"
                    :title="detailOf(check)!.message!.text"
                  >
                    {{ detailOf(check)!.message!.location }} {{ detailOf(check)!.message!.text }}
                  </span>
                </button>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </template>
  </UPopover>
</template>
