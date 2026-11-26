<script setup lang="ts">
import { sameLogin, seenActors } from '@core/domain/threadState'

const { snapshots } = useWorkspace()
const {
  ignoredLogins,
  setIgnoredLogins,
  countedBots,
  setCountedBots,
  reviewBots,
  setReviewBots,
  requireAllApprovals,
  setRequireAllApprovals,
} = usePreferences()

const seen = computed(() => seenActors(snapshots.value.values()))
const everyone = computed(() => seen.value.map(actor => actor.login))
const bots = computed(() => seen.value.filter(actor => actor.kind === 'bot').map(actor => actor.login))

/** Ignoring is checked first, so counting these bots changes nothing. */
const alsoIgnored = computed(() =>
  countedBots.value.filter(bot => ignoredLogins.value.some(login => sameLogin(login, bot))),
)
const alsoIgnoredNote = computed(() => {
  const verb = alsoIgnored.value.length === 1 ? 'is' : 'are'
  return `${alsoIgnored.value.join(', ')} ${verb} also ignored, so their comments still don’t count.`
})
</script>

<template>
  <SettingsSection label="Ignored">
    <SettingsRow description="Their comments never put a thread in your inbox." stacked>
      <SettingsLoginsInput
        :model-value="ignoredLogins"
        :suggestions="everyone"
        placeholder="Add a login…"
        @update:model-value="setIgnoredLogins"
      />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Bots that count as people">
    <SettingsRow
      description="Their comments and review summaries count like anyone else’s, so they can put a thread in your inbox."
      stacked
    >
      <SettingsLoginsInput
        :model-value="countedBots"
        :suggestions="bots"
        placeholder="Add a bot…"
        @update:model-value="setCountedBots"
      />
      <p v-if="alsoIgnored.length" class="text-sm text-warning">
        {{ alsoIgnoredNote }}
      </p>
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Bots whose reviews count">
    <SettingsRow
      description="Their approvals and change requests count toward a PR’s review state like a person’s. Other bot reviews are only listed."
      stacked
    >
      <SettingsLoginsInput
        :model-value="reviewBots"
        :suggestions="bots"
        placeholder="Add a bot…"
        @update:model-value="setReviewBots"
      />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Approvals">
    <SettingsRow
      v-slot="{ id }"
      label="Wait for every reviewer"
      description="Your PR counts as approved once everyone who reviewed or was asked has approved. Turned off, GitHub calling it approved is enough, or a single approval where reviews aren’t required."
    >
      <USwitch :id="id" :model-value="requireAllApprovals" @update:model-value="setRequireAllApprovals" />
    </SettingsRow>
  </SettingsSection>
</template>
