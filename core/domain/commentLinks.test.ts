import { describe, expect, it } from 'vitest'
import {
  compileRule,
  draftFromRule,
  draftRule,
  extractLinks,
  linearSource,
  linkSourceEvents,
  linkSources,
  resolvePrLinks,
  ruleFromDraft,
  type LinkRule,
} from './commentLinks'
import type { Actor, ConvEvent, PullSnapshot } from './types'

// Real comments from acme/site, as GitHub returns their bodies.
const LINEAR_SINGLE = `<!-- linear-linkback -->
<details>
<summary><a href="https://linear.app/acme/issue/WEB-421/add-link-to-docs-in-export-dialog">WEB-421 Add link to docs in export dialog</a></summary>
<p>

Add 'Learn more' button to [https://www.acme.dev/guides/adding-icons](<https://www.acme.dev/guides/adding-icons>)
</p>
</details>
<!-- linear-review-link -->
<p><a href="https://linear.app/acme/review/featui-forms-add-learn-more-button-to-export-dialog-1a2b3c4d5e6f?openGuide=true">Review in Linear</a></p>
`

const LINEAR_WITH_LINKS = `<!-- linear-linkback --><details><summary><a href="https://linear.app/acme/issue/WEB-252/use-virtual-list-for-emoji-picker">WEB-252 Use virtual list for emoji picker</a></summary><p>The emoji picker shows about 1,3k emoji. From a quick research this library seems like a popular and maintained choice: [GitHub - inokawa/virtua: A zero-config, fast and small virtual list.](https://github.com/inokawa/virtua)[Installation | TanStack Virtual Docs](https://tanstack.com/virtual/latest/docs/installation#svelte) See also [WEB-100](https://linear.app/acme/issue/WEB-100/other)</p></details><!-- linear-review-link --><p><a href="https://linear.app/acme/review/fixweb-render-list-items-lazily-6f5e4d3c2b1a?openGuide=true">Review in Linear</a></p>`

const LINEAR_NO_DESCRIPTION = `<!-- linear-linkback -->
<p><a href="https://linear.app/acme/issue/OPS-108/migrate-workers">OPS-108 Migrate workers</a></p>`

const STORYBOOK = `**Storybook has been deployed!** 📖
* https://docs.acme.dev/pull/4314/components/
<!-- thollander/actions-comment-pull-request "storybook-deployed" -->`

const STORYBOOK_BLOCKS = `🎉 The Storybook has been deployed to https://docs.acme.dev/~repos/ui-kit/pull/4417/!
<!-- thollander/actions-comment-pull-request "storybook-deployed" -->`

const VISUAL_TESTS = `<!-- visual-tests-comment -->
### Visual Tests
#### :information_source: Visual tests completed

[View report](https://app.acme.test/admin/visual-tests?external=5551234-1-abcd) (or view [HTML version](https://visual-tests.acme.dev/5551234-1-abcd/index.html))

###### Last updated: 2026-10-28 11:55:01 UTC`

const VISUAL_TESTS_STARTED = `<!-- visual-tests-comment -->
### Visual Tests
#### :hourglass_flowing_sand: Visual tests started...`

const linear: Actor = { login: 'linear-code', kind: 'bot' }
const actions: Actor = { login: 'github-actions', kind: 'bot' }
const person: Actor = { login: 'mallory', kind: 'user' }

let nextId = 0
function comment(actor: Actor, body: string, extra: Partial<ConvEvent> = {}): ConvEvent {
  const id = `c${nextId++}`
  return {
    id,
    kind: 'comment',
    prKey: 'o/r#1',
    threadKey: 'o/r#1:main',
    at: `2026-01-01T00:00:${String(nextId).padStart(2, '0')}Z`,
    actor,
    body,
    remote: { kind: 'issue_comment', id, can: { edit: false, delete: false, react: true } },
    ...extra,
  }
}

const snap = (events: ConvEvent[], repo = 'o/r') => ({ pr: { repo } as PullSnapshot['pr'], events })

const chartRule: LinkRule = {
  id: 'chart',
  label: 'Visual tests',
  repo: 'o/r',
  author: 'github-actions',
  marker: '<!-- visual-tests-comment -->',
  links: [
    { label: 'Report', textIncludes: 'View report' },
    { label: null, textIncludes: 'HTML version' },
  ],
}
const storybookRule: LinkRule = {
  id: 'storybook',
  label: 'Storybook',
  repo: null,
  author: 'github-actions',
  marker: '"storybook-deployed"',
  links: [{ label: null, urlIncludes: 'docs.acme.dev/' }],
}

describe('extractLinks', () => {
  it('reads markdown, anchor and bare links in order', () => {
    expect(extractLinks(VISUAL_TESTS).map(l => l.text)).toEqual(['View report', 'HTML version'])
    expect(extractLinks(STORYBOOK)).toEqual([
      {
        text: 'https://docs.acme.dev/pull/4314/components/',
        url: 'https://docs.acme.dev/pull/4314/components/',
        form: 'bare',
      },
    ])
  })

  it('leaves sentence punctuation off a bare URL', () => {
    expect(extractLinks(STORYBOOK_BLOCKS)[0]!.url).toBe('https://docs.acme.dev/~repos/ui-kit/pull/4417/')
  })

  it('reads markdown links with the URL in angle brackets', () => {
    expect(extractLinks(LINEAR_SINGLE)[1]!.url).toBe('https://www.acme.dev/guides/adding-icons')
  })

  it('drops anything that isn’t a web link', () => {
    expect(
      extractLinks('[x](javascript:alert(1)) <a href="javascript:alert(1)">y</a> <a href="data:text/html,hi">z</a>'),
    ).toEqual([])
  })

  it('ignores links inside HTML comments, which nobody sees', () => {
    expect(extractLinks('<!-- https://hidden.example -->')).toEqual([])
  })

  it('decodes entities in anchors', () => {
    expect(extractLinks('<a href="https://x.dev/?a=1&amp;b=2">A &amp; B</a>')).toEqual([
      { text: 'A & B', url: 'https://x.dev/?a=1&b=2', form: 'html' },
    ])
  })
})

describe('linearSource', () => {
  it('takes the issue and leaves out the review link', () => {
    expect(linearSource.extract(LINEAR_SINGLE)).toEqual([
      {
        label: 'WEB-421 Add link to docs in export dialog',
        url: 'https://linear.app/acme/issue/WEB-421/add-link-to-docs-in-export-dialog',
      },
    ])
  })

  it('leaves out links in the issue’s own text, even to other issues', () => {
    expect(linearSource.extract(LINEAR_WITH_LINKS).map(l => l.label)).toEqual([
      'WEB-252 Use virtual list for emoji picker',
    ])
  })

  it('reads the short form an issue without a description gets', () => {
    expect(linearSource.extract(LINEAR_NO_DESCRIPTION).map(l => l.label)).toEqual(['OPS-108 Migrate workers'])
  })

  it('takes every issue in one comment', () => {
    expect(linearSource.extract(LINEAR_SINGLE + LINEAR_NO_DESCRIPTION).map(l => l.label.split(' ')[0])).toEqual([
      'WEB-421',
      'OPS-108',
    ])
  })
})

describe('resolvePrLinks', () => {
  const sources = linkSources([chartRule, storybookRule])

  it('groups links per source, in source order', () => {
    const groups = resolvePrLinks(
      snap([comment(actions, STORYBOOK), comment(linear, LINEAR_SINGLE), comment(actions, VISUAL_TESTS)]),
      sources,
    )
    expect(groups.map(g => [g.label, g.links.map(l => l.label)])).toEqual([
      ['Linear', ['WEB-421 Add link to docs in export dialog']],
      ['Visual tests', ['Report', 'HTML version']],
      // A link whose text is its URL is named after its group.
      ['Storybook', ['Storybook']],
    ])
  })

  it('collects issues across linkback comments', () => {
    const groups = resolvePrLinks(snap([comment(linear, LINEAR_SINGLE), comment(linear, LINEAR_WITH_LINKS)]), sources)
    expect(groups[0]!.links.map(l => l.label.split(' ')[0])).toEqual(['WEB-421', 'WEB-252'])
  })

  it('shows a link said twice once, pointing at the newer comment', () => {
    const older = comment(actions, STORYBOOK)
    const newer = comment(actions, STORYBOOK)
    const [group] = resolvePrLinks(snap([newer, older].reverse()), [compileRule(storybookRule)])
    expect(group!.links).toHaveLength(1)
    expect(group!.links[0]!.eventId).toBe(newer.id)
  })

  it('ignores a copied marker from someone who isn’t the bot', () => {
    const forged = LINEAR_SINGLE.replace('https://linear.app/acme/issue/WEB-421', 'https://evil.example/issue/WEB-421')
    expect(
      resolvePrLinks(snap([comment({ login: 'linear-code', kind: 'user' }, forged), comment(person, forged)]), sources),
    ).toEqual([])
  })

  it('skips minimized comments and those outside the conversation', () => {
    const minimized = comment(linear, LINEAR_SINGLE, { minimized: true })
    const inline = comment(linear, LINEAR_SINGLE, {
      remote: { kind: 'review_comment', id: 'x', can: { edit: false, delete: false, react: false } },
    })
    expect(resolvePrLinks(snap([minimized, inline]), sources)).toEqual([])
  })

  it('has nothing for visual tests that are still running', () => {
    expect(resolvePrLinks(snap([comment(actions, VISUAL_TESTS_STARTED)]), sources)).toEqual([])
  })

  it('keeps a rule to its repo', () => {
    expect(resolvePrLinks(snap([comment(actions, VISUAL_TESTS)], 'o/other'), sources)).toEqual([])
  })
})

describe('linkSourceEvents', () => {
  it('names every comment a source reads, even one without links yet', () => {
    const started = comment(actions, VISUAL_TESTS_STARTED)
    const human = comment(person, 'Looks good')
    const labels = linkSourceEvents(snap([started, human]), linkSources([chartRule]))
    expect([...labels]).toEqual([[started.id, 'Visual tests']])
  })
})

describe('draftRule', () => {
  it('prefills a rule from the tool’s marker, heading and links', () => {
    const draft = draftRule(comment(actions, VISUAL_TESTS), 'o/r')
    expect(draft).toMatchObject({
      label: 'Visual Tests',
      repo: 'o/r',
      author: 'github-actions',
      marker: '<!-- visual-tests-comment -->',
    })
    expect(draft.links.map(l => [l.label, l.picked, l.selector])).toEqual([
      ['View report', true, { textIncludes: 'View report' }],
      ['HTML version', false, { textIncludes: 'HTML version' }],
    ])
  })

  it('picks a bare URL by host and first folder, which don’t change between PRs', () => {
    const draft = draftRule(comment(actions, STORYBOOK), 'o/r')
    expect(draft.label).toBe('Storybook has been deployed')
    expect(draft.links[0]).toMatchObject({ label: '', selector: { urlIncludes: 'docs.acme.dev/pull/' } })
  })

  it('round-trips into a rule that finds the same link on another PR', () => {
    const draft = draftRule(comment(actions, STORYBOOK), 'o/r')
    const rule = ruleFromDraft({ ...draft, label: 'Storybook' }, 'r1')!
    const other = STORYBOOK.replaceAll('4314', '4999')
    expect(compileRule(rule).extract(other)).toEqual([
      { label: 'Storybook', url: 'https://docs.acme.dev/pull/4999/components/' },
    ])
  })

  it('turns a saved rule back into a draft that saves the same', () => {
    expect(ruleFromDraft(draftFromRule(chartRule), chartRule.id)).toEqual(chartRule)
  })

  it('makes no rule from a picked link that matches nothing', () => {
    const draft = draftFromRule(chartRule)
    draft.links[0]!.selector = { textIncludes: '  ' }
    expect(ruleFromDraft(draft, 'r')).toBeNull()
  })

  it('makes no rule without a picked link or a name', () => {
    const draft = draftRule(comment(actions, VISUAL_TESTS), 'o/r')
    expect(ruleFromDraft({ ...draft, links: draft.links.map(l => ({ ...l, picked: false })) }, 'r')).toBeNull()
    expect(ruleFromDraft({ ...draft, label: ' ' }, 'r')).toBeNull()
  })
})
