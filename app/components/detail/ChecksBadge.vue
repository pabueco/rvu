<script setup lang="ts">
import { CHECK_FAILURE_LABELS, checkSections, checksBreakdown, checksLabel } from '@core/domain/prStatus'
import type { CheckItem, CheckKind, CheckSummary } from '@core/domain/types'
import { collapseKeys } from '@core/views/collapseKeys'

const props = defineProps<{ checks: CheckSummary }>()

const commands = usePrCommands()
const { details, load } = useCheckDetails()

const BADGES = {
  success: { icon: 'i-lucide-circle-check', color: 'success' },
  failure: { icon: 'i-lucide-circle-x', color: 'error' },
  cancelled: { icon: 'i-lucide-circle-slash', color: 'neutral' },
  pending: { icon: 'i-lucide-circle-dashed', color: 'warning' },
} as const satisfies Record<CheckSummary['state'], { icon: string, color: string }>

const ROW_ICONS: Record<CheckKind, { name: string, class: string }> = {
  failed: { name: 'i-lucide-circle-x', class: 'text-error' },
  cancelled: { name: 'i-lucide-circle-slash', class: 'text-muted' },
  running: { name: 'i-lucide-circle-dashed', class: 'text-warning' },
  passed: { name: 'i-lucide-circle-check', class: 'text-success' },
  skipped: { name: 'i-lucide-circle-minus', class: 'text-dimmed' },
}

const sections = computed(() => checkSections(props.checks))

// There can be dozens of these, and they rarely need a look.
const COLLAPSED_BY_DEFAULT: Record<CheckKind, boolean> = {
  failed: false,
  cancelled: false,
  running: false,
  passed: true,
  skipped: true,
}
const { isCollapsed, toggle } = useCollapsed()
const collapsed = (kind: CheckKind) => isCollapsed(collapseKeys.checks(kind), COLLAPSED_BY_DEFAULT[kind])

const detailOf = (check: CheckItem) => check.id ? details.value[check.id] : undefined
</script>

<template>
  <UPopover
    mode="hover"
    :open-delay="150"
    :close-delay="150"
    :content="{ align: 'start' }"
    @update:open="(open: boolean) => open && load(checks)"
  >
    <UButton size="xs" variant="soft" v-bind="BADGES[checks.state]" class="shrink-0" :label="checksLabel(checks)" @click="commands.openChecks" />
    <template #content>
      <div class="w-md max-w-full text-sm">
        <!-- A summary cached before it held the checks has only its counts. -->
        <p v-if="!sections.length" class="px-3 py-2 text-muted">
          {{ checksBreakdown(checks) }}
        </p>
        <div v-else class="max-h-96 overflow-y-auto p-1">
          <section v-for="section in sections" :key="section.kind">
            <SidebarCollapseHeader
              :collapsed="collapsed(section.kind)"
              @toggle="toggle(collapseKeys.checks(section.kind), COLLAPSED_BY_DEFAULT[section.kind])"
            >
              <span class="font-medium">{{ section.label }}</span>
              <span class="text-muted">{{ section.checks.length }}</span>
            </SidebarCollapseHeader>
            <ul v-if="!collapsed(section.kind)">
              <li v-for="check in section.checks" :key="check.id ?? check.name">
                <button
                  type="button"
                  class="w-full rounded-sm px-2 py-1 text-start transition-colors hover:bg-elevated"
                  :title="check.name"
                  @click="commands.openCheck(check.url)"
                >
                  <span class="flex items-center gap-1.5">
                    <UIcon :name="ROW_ICONS[check.kind].name" class="size-4 shrink-0" :class="ROW_ICONS[check.kind].class" />
                    <span class="min-w-0 flex-1 truncate">{{ check.name }}</span>
                    <span v-if="check.failure" class="shrink-0 text-error">{{ CHECK_FAILURE_LABELS[check.failure] }}</span>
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
