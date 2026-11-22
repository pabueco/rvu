<script setup lang="ts">
import { sameLogin, seenActors } from '@core/domain/threadState'

const { ignoredLogins, setIgnoredLogins, countedBots, setCountedBots, reviewBots, setReviewBots, snapshots } = useWorkspace()

const seen = computed(() => seenActors(snapshots.value.values()))
const everyone = computed(() => seen.value.map(actor => actor.login))
const bots = computed(() => seen.value.filter(actor => actor.kind === 'bot').map(actor => actor.login))

/** Ignoring is checked first, so counting these bots changes nothing. */
const alsoIgnored = computed(() => countedBots.value.filter(bot => ignoredLogins.value.some(login => sameLogin(login, bot))))
</script>

<template>
  <SettingsSection label="Ignored">
    <SettingsRow description="Their comments never put a thread in your inbox." stacked>
      <SettingsLoginsInput :model-value="ignoredLogins" :suggestions="everyone" placeholder="Add a login…" @update:model-value="setIgnoredLogins" />
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Bots that count as people">
    <SettingsRow description="Their comments and review summaries count like anyone else’s, so they can put a thread in your inbox." stacked>
      <SettingsLoginsInput :model-value="countedBots" :suggestions="bots" placeholder="Add a bot…" @update:model-value="setCountedBots" />
      <p v-if="alsoIgnored.length" class="text-xs text-warning">
        {{ alsoIgnored.join(', ') }} {{ alsoIgnored.length === 1 ? 'is' : 'are' }} also ignored, so their comments still don’t count.
      </p>
    </SettingsRow>
  </SettingsSection>

  <SettingsSection label="Bots whose reviews count">
    <SettingsRow description="Their approvals and change requests count toward a PR’s review state like a person’s. Other bot reviews are only listed." stacked>
      <SettingsLoginsInput :model-value="reviewBots" :suggestions="bots" placeholder="Add a bot…" @update:model-value="setReviewBots" />
    </SettingsRow>
  </SettingsSection>
</template>
