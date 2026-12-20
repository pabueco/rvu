<script setup lang="ts">
import type { SettingsPane } from '~/composables/useAppDialogs'

const open = defineModel<boolean>('open', { required: true })
const { settingsPane } = useAppDialogs()
const { repos } = useWorkspace()
const { linkRules, actions, agents } = usePreferences()

interface PaneEntry {
  id: SettingsPane
  label: string
  icon: string
  description: string
  count?: number
}

const groups = computed<{ label?: string; panes: PaneEntry[] }[]>(() => [
  {
    panes: [
      {
        id: 'general',
        label: 'General',
        icon: 'i-lucide-sliders-horizontal',
        description: 'How the app starts, and how it names stacks.',
      },
      {
        id: 'notifications',
        label: 'Notifications',
        icon: 'i-lucide-bell',
        description: 'What rvu tells you about while you’re in another app.',
      },
      {
        id: 'appearance',
        label: 'Appearance',
        icon: 'i-lucide-type',
        description: 'The theme, sizes, the PR list and threads.',
      },
      {
        id: 'replying',
        label: 'Replying',
        icon: 'i-lucide-message-square',
        description: 'Where you write replies, and when drafts go out.',
      },
      {
        id: 'code',
        label: 'Code',
        icon: 'i-lucide-code',
        description: 'How diffs look, the font for code everywhere, and your editor.',
      },
      {
        id: 'documents',
        label: 'Documents',
        icon: 'i-lucide-file-text',
        description: 'How documents read: fonts, sizes and spacing.',
      },
    ],
  },
  {
    label: 'Rules',
    panes: [
      {
        id: 'people',
        label: 'People & bots',
        icon: 'i-lucide-users',
        description: 'Whose comments and reviews count toward a thread’s state.',
      },
      {
        id: 'links',
        label: 'PR links',
        icon: 'i-lucide-link',
        description: 'Links that tools post as comments, shown above a PR’s threads.',
        count: linkRules.value.length,
      },
      {
        id: 'actions',
        label: 'Actions',
        icon: 'i-lucide-play',
        description: 'Prompts and commands to run on a PR, from its header.',
        count: actions.value.length,
      },
      {
        id: 'inspection',
        label: 'Inspection',
        icon: 'i-lucide-scan-search',
        description: 'What Inspect runs on a PR, and the action that checks it.',
      },
      {
        id: 'agents',
        label: 'Agents',
        icon: 'i-lucide-bot',
        description: 'Commands that answer your questions and run your prompts.',
        count: agents.value.length,
      },
    ],
  },
  {
    panes: [
      {
        id: 'repos',
        label: 'Repos',
        icon: 'i-lucide-folder-git-2',
        description: 'Where each repo is checked out, and where its links lead.',
        count: repos.value.length,
      },
    ],
  },
])

const current = computed(
  () =>
    groups.value.flatMap(group => group.panes).find(pane => pane.id === settingsPane.value) ??
    groups.value[0]!.panes[0]!,
)
</script>

<template>
  <UModal
    v-model:open="open"
    title="Settings"
    description="Changes are saved automatically, on this device."
    :ui="{ content: 'max-w-7xl h-[min(52rem,calc(100dvh-4rem))] overflow-hidden' }"
  >
    <template #content>
      <div class="grid h-full grid-cols-[12.5rem_1fr]">
        <nav aria-label="Settings" class="flex min-h-0 flex-col gap-3 overflow-y-auto border-e border-default p-2">
          <h2 class="px-2 pt-1.5 text-base font-semibold text-highlighted">Settings</h2>

          <div
            v-for="(group, index) in groups"
            :key="index"
            class="space-y-px"
            :class="{ 'border-t border-default pt-3': index > 0 }"
          >
            <h3 v-if="group.label" class="px-2 pb-1 text-xs font-medium text-muted">
              {{ group.label }}
            </h3>
            <SidebarNavRow
              v-for="pane in group.panes"
              :key="pane.id"
              :icon="pane.icon"
              :label="pane.label"
              :current="pane.id === settingsPane"
              @select="settingsPane = pane.id"
            >
              <span v-if="pane.count" class="text-xs text-dimmed tabular-nums">{{ pane.count }}</span>
            </SidebarNavRow>
          </div>

          <p class="mt-auto px-2 pb-1 text-sm text-dimmed">Changes are saved automatically, on this device.</p>
        </nav>

        <section class="flex min-h-0 min-w-0 flex-col">
          <header class="flex items-start gap-3 border-b border-default px-5 pt-4 pb-3">
            <div class="min-w-0 flex-1">
              <h2 class="text-base font-semibold text-highlighted">
                {{ current.label }}
              </h2>
              <p class="text-sm text-muted">
                {{ current.description }}
              </p>
            </div>
            <UButton icon="i-lucide-x" variant="ghost" color="neutral" aria-label="Close" @click="open = false" />
          </header>

          <!-- Keyed, so each pane opens scrolled to its top. -->
          <div :key="settingsPane" class="@container min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pt-4 pb-6">
            <SettingsGeneralPane v-if="settingsPane === 'general'" />
            <SettingsNotificationsPane v-else-if="settingsPane === 'notifications'" />
            <SettingsAppearancePane v-else-if="settingsPane === 'appearance'" />
            <SettingsReplyingPane v-else-if="settingsPane === 'replying'" />
            <SettingsCodePane v-else-if="settingsPane === 'code'" />
            <SettingsDocumentsPane v-else-if="settingsPane === 'documents'" />
            <SettingsPeoplePane v-else-if="settingsPane === 'people'" />
            <SettingsLinksPane v-else-if="settingsPane === 'links'" />
            <SettingsActionsPane v-else-if="settingsPane === 'actions'" />
            <SettingsInspectionPane v-else-if="settingsPane === 'inspection'" />
            <SettingsAgentsPane v-else-if="settingsPane === 'agents'" />
            <SettingsReposPane v-else-if="settingsPane === 'repos'" />
          </div>
        </section>
      </div>
    </template>
  </UModal>
</template>
