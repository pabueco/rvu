<script setup lang="ts">
import type { NotificationSettings } from '@core/domain/notifications'
import { openNotificationSettings } from '~/platform/tauri'
import { whenPicked } from './options'

const { settings, setNotificationSettings, permitted, refreshPermission, sendTest } = useNotifications()

// It may have been turned on in System Settings since the app asked.
void refreshPermission()

const runOptions: { label: string, value: NotificationSettings['runs'] }[] = [
  { label: 'Always', value: 'always' },
  { label: 'If it fails', value: 'failures' },
  { label: 'Never', value: 'never' },
]
const pickRuns = whenPicked(runOptions, runs => setNotificationSettings({ runs }))
</script>

<template>
  <SettingsSection>
    <SettingsRow>
      <p class="flex min-w-0 flex-1 items-center gap-2 text-sm text-muted" role="status">
        <span class="size-2 shrink-0 rounded-full" :class="permitted ? 'bg-success' : 'bg-warning'" />
        {{ permitted ? 'Allowed in System Settings' : 'Turned off in System Settings' }}
      </p>
      <UButton v-if="permitted" label="Send a test" size="sm" variant="soft" color="neutral" @click="sendTest" />
      <UButton v-else label="Open System Settings" size="sm" variant="soft" color="neutral" @click="openNotificationSettings" />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Notify me when">
    <SettingsRow v-slot="{ id }" label="A thread needs you" description="A new reply where it’s your turn. More than three at once become one summary.">
      <USwitch :id="id" :model-value="settings.threads" @update:model-value="setNotificationSettings({ threads: $event })" />
    </SettingsRow>
    <SettingsRow v-slot="{ id }" label="Someone asks for your review" description="Also when they ask again after you’ve reviewed.">
      <USwitch :id="id" :model-value="settings.reviewRequests" @update:model-value="setNotificationSettings({ reviewRequests: $event })" />
    </SettingsRow>
    <SettingsRow label="An action finishes" description="Runs that are on screen when they end stay quiet.">
      <UTabs
        :model-value="settings.runs"
        :items="runOptions"
        :content="false"
        variant="pill"
        color="neutral"
        size="xs"
        :ui="{ list: 'w-auto' }"
        aria-label="Notify when an action finishes"
        @update:model-value="pickRuns"
      />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Dock">
    <SettingsRow v-slot="{ id }" label="Show the inbox count on the Dock icon">
      <USwitch :id="id" :model-value="settings.dockBadge" @update:model-value="setNotificationSettings({ dockBadge: $event })" />
    </SettingsRow>
  </SettingsSection>
</template>
