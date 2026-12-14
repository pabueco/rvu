import preview from '../../.storybook/preview'
import { withWorkspace } from '../../.storybook/workspace'
import { codeDisplayPreference } from '~/composables/preferences/settings'
import { DEFAULT_CODE_DISPLAY } from '~/lib/codeDisplay'
import MarkdownBody from './MarkdownBody.vue'

const meta = preview.meta({ component: MarkdownBody })

export const Comment = meta.story({
  args: {
    variant: 'comment',
    html: "<p>Good call, done. It reads <code>expiresAt</code> now, and the tests cover an expired session.</p><ul><li>One less round trip</li><li>No 401 flash on load</li></ul><h3>Still open</h3><p>Refreshing a token that expires mid-request still fails once. I'd leave that for a follow-up.</p>",
  },
})

export const CodeBlock = meta.story({
  args: {
    html: '<p>Something like this?</p><pre><code class="language-ts">if (!session || session.expiresAt &lt; Date.now()) {\n  return null\n}</code></pre>',
  },
})

/** A block in each of two languages, and one in a language the highlighter doesn't know, as plain text. */
const codeInThreeLanguages = [
  '<pre><code class="language-ts">export function expired(session: Session): boolean {\n  // A minute early, so a request in flight still gets through.\n  return session.expiresAt - 60_000 &lt; Date.now()\n}</code></pre>',
  '<pre><code class="language-python">def retry_after(wait_ms: int) -&gt; str:\n    """Seconds, rounded up, as the header wants."""\n    return str(math.ceil(wait_ms / 1000))</code></pre>',
  '<pre><code class="language-not-a-language">limit: 10/min per token\nburst: 2</code></pre>',
].join('')

/** Colored with the code theme for the look, on the app's background. */
export const CodeInYourTheme = meta.story({ args: { html: codeInThreeLanguages } })

/**
 * With "Use the theme’s background" on in Settings, as diffs have it. Pierre's themes share the
 * app's background, so these are themes with their own.
 */
export const CodeOnTheThemeBackground = meta.story({
  args: { html: codeInThreeLanguages },
  decorators: [
    withWorkspace({
      setup: () =>
        void codeDisplayPreference.set({
          ...DEFAULT_CODE_DISPLAY,
          lightTheme: 'solarized-light',
          darkTheme: 'dracula',
          themeBackground: true,
        }),
    }),
  ],
})

// Over 20 lines, so it starts folded.
const exportLimits = {
  plans: [
    { name: 'free', perMinute: 10, burst: 2, retryAfter: 60 },
    { name: 'team', perMinute: 60, burst: 10, retryAfter: 10 },
    { name: 'enterprise', perMinute: 600, burst: 100, retryAfter: 1 },
  ],
  storage: { kind: 'redis', keyPrefix: 'export-limit:', ttlSeconds: 120 },
  response: { status: 429, headers: ['Retry-After', 'X-RateLimit-Remaining'] },
}

export const LongCode = meta.story({
  args: {
    html: `<p>The limits per plan, as the endpoint reads them:</p><pre><code class="language-json">${JSON.stringify(exportLimits, null, 2)}\n</code></pre>`,
  },
})

export const Description = meta.story({
  args: {
    html: '<h2>Why</h2><p>Exports could take the database down. This caps them at <strong>10 a minute</strong> per token.</p><blockquote><p>Over the limit gets a 429 with Retry-After.</p></blockquote><table><thead><tr><th>Plan</th><th>Limit</th></tr></thead><tbody><tr><td>Free</td><td>10/min</td></tr><tr><td>Team</td><td>60/min</td></tr></tbody></table>',
  },
})
