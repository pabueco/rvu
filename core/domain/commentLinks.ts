// Links that tools post as PR comments, such as a Linear issue or a deployed preview,
// lifted out of the conversation. Comment bodies are other people's text, so nothing
// here uses a pattern someone else wrote, and only web links come out.
import { sameLogin } from './threadState'
import type { ConvEvent, PullSnapshot } from './types'

export interface FoundLink {
  label: string
  url: string
}

/** Turns a comment into links. Built-ins are code, and saved rules compile to one. */
export interface LinkSource {
  id: string
  /** The group name, such as "Linear" or "Visual tests". */
  label: string
  /** Null means every repo. */
  repo: string | null
  /** Only bot comments by this login are read, since anyone could copy a marker. */
  author: string
  /** Text the comment has to contain, usually an HTML comment the tool leaves. */
  marker: string
  extract(body: string): FoundLink[]
}

/** Which link a rule takes. Plain text matches, so a rule can't be made slow or clever. */
export interface LinkSelector {
  /** Null uses the link's own text. */
  label: string | null
  textIncludes?: string
  urlIncludes?: string
}

/** What the user saves. Links that no selector picks are ignored. */
export interface LinkRule {
  id: string
  label: string
  repo: string | null
  author: string
  marker: string
  links: LinkSelector[]
}

export interface PrLink extends FoundLink {
  /** The comment it came from, the newest one if several said the same. */
  eventId: string
}

export interface PrLinkGroup {
  sourceId: string
  label: string
  links: PrLink[]
}

export interface ExtractedLink {
  text: string
  url: string
  /** How it was written. A tool's own links are often HTML, while quoted text is markdown. */
  form: 'markdown' | 'html' | 'bare'
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" }
const decode = (text: string) => text.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, name: string) => ENTITIES[name]!)

/** Only web links. Anything else, such as `javascript:`, is dropped. */
function webUrl(raw: string): string | null {
  try {
    const url = new URL(decode(raw.trim()))
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

const plainText = (html: string) =>
  decode(html.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()

/** Markdown links, `<a href>` links and bare URLs, in that order of trying at each place. */
const LINK =
  /\[([^\]\n]*)\]\(<?(https?:\/\/[^\s)>]+)>?\)|<a\s[^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>|(https?:\/\/[^\s<>"'`\])]+)/gi

/** Punctuation that ends a sentence rather than a bare URL, such as "deployed to …/4417/!". */
const TRAILING = /[.,!?:;]+$/

/** Every web link in a comment, in order. HTML comments are skipped, as nothing shows them. */
export function extractLinks(body: string): ExtractedLink[] {
  const links: ExtractedLink[] = []
  const visible = body.replace(/<!--[\s\S]*?-->/g, ' ')
  for (const match of visible.matchAll(LINK)) {
    const [, mdText, mdUrl, aUrl, aText, bare] = match
    const url = webUrl(mdUrl ?? aUrl ?? bare!.replace(TRAILING, ''))
    if (!url) continue
    const text = plainText(mdText ?? aText ?? '')
    const form = mdUrl ? 'markdown' : aUrl !== undefined ? 'html' : 'bare'
    links.push({ text: text || url, url, form })
  }
  return links
}

const isUrlText = (link: ExtractedLink) => /^https?:\/\//i.test(link.text)

function picks(selector: LinkSelector, link: ExtractedLink): boolean {
  return (
    (selector.textIncludes === undefined || link.text.includes(selector.textIncludes)) &&
    (selector.urlIncludes === undefined || link.url.includes(selector.urlIncludes))
  )
}

export function compileRule(rule: LinkRule): LinkSource {
  return {
    id: rule.id,
    label: rule.label,
    repo: rule.repo,
    author: rule.author,
    marker: rule.marker,
    extract(body) {
      const links = extractLinks(body)
      return rule.links.flatMap(selector => {
        const link = links.find(l => picks(selector, l))
        if (!link) return []
        return [{ label: selector.label || (isUrlText(link) ? rule.label : link.text), url: link.url }]
      })
    },
  }
}

const LINEAR_ISSUE = /\/issue\/([A-Z][A-Z0-9]*-\d+)(?:[/?#]|$)/

/**
 * Linear's linkback comment names each issue in an HTML link whose text starts with its
 * key. Its "Review in Linear" link doesn't, and an issue's own text is markdown, so a
 * mention of another issue there doesn't count as linking it.
 */
export const linearSource: LinkSource = {
  id: 'linear',
  label: 'Linear',
  repo: null,
  author: 'linear-code',
  marker: '<!-- linear-linkback -->',
  extract: body =>
    extractLinks(body).flatMap(link => {
      if (link.form !== 'html') return []
      const key = LINEAR_ISSUE.exec(new URL(link.url).pathname)?.[1]
      return key && link.text.startsWith(key) ? [{ label: link.text, url: link.url }] : []
    }),
}

const BUILT_IN_SOURCES: LinkSource[] = [linearSource]

export const linkSources = (rules: LinkRule[]): LinkSource[] => [...BUILT_IN_SOURCES, ...rules.map(compileRule)]

/** Whether a source reads this comment. Only the conversation's own comments count. */
function readsComment(source: LinkSource, event: ConvEvent, repo: string): boolean {
  return (
    event.kind === 'comment' &&
    event.remote?.kind === 'issue_comment' &&
    !event.minimized &&
    event.actor?.kind === 'bot' &&
    sameLogin(event.actor.login, source.author) &&
    (source.repo === null || source.repo === repo) &&
    (event.body ?? '').includes(source.marker)
  )
}

const oldestFirst = (events: ConvEvent[]) => [...events].sort((a, b) => a.at.localeCompare(b.at))

/**
 * One group per source that found something. Every matching comment counts, so issues
 * linked in several comments all show, and a link said twice shows once.
 */
export function resolvePrLinks(snapshot: Pick<PullSnapshot, 'pr' | 'events'>, sources: LinkSource[]): PrLinkGroup[] {
  const comments = oldestFirst(snapshot.events)
  const groups: PrLinkGroup[] = []
  for (const source of sources) {
    const byUrl = new Map<string, PrLink>()
    for (const event of comments) {
      if (!readsComment(source, event, snapshot.pr.repo)) continue
      for (const link of source.extract(event.body ?? '')) {
        const known = byUrl.get(link.url)
        // The newest comment says it best, such as an edited label, but the place stays.
        if (known) Object.assign(known, { label: link.label, eventId: event.id })
        else byUrl.set(link.url, { ...link, eventId: event.id })
      }
    }
    if (byUrl.size) groups.push({ sourceId: source.id, label: source.label, links: [...byUrl.values()] })
  }
  return groups
}

/** The comments a source reads, with its label, so the conversation can fold them away. */
export function linkSourceEvents(
  snapshot: Pick<PullSnapshot, 'pr' | 'events'>,
  sources: LinkSource[],
): Map<string, string> {
  const labels = new Map<string, string>()
  for (const event of snapshot.events) {
    const source = sources.find(s => readsComment(s, event, snapshot.pr.repo))
    if (source) labels.set(event.id, source.label)
  }
  return labels
}

export interface DraftLink extends Omit<ExtractedLink, 'form'> {
  picked: boolean
  label: string
  selector: Omit<LinkSelector, 'label'>
}

export interface RuleDraft {
  label: string
  repo: string | null
  author: string
  marker: string
  links: DraftLink[]
}

/** Removes emoji and `:emoji:` codes, which a heading often carries. */
const withoutEmoji = (text: string) =>
  text
    .replace(/:[a-z0-9_+-]+:/g, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()

function draftLabel(body: string): string {
  const visible = body.replace(/<!--[\s\S]*?-->/g, '')
  const heading = /^#{1,6}\s+(.+)$/m.exec(visible)?.[1] ?? /\*\*(.+?)\*\*/.exec(visible)?.[1] ?? ''
  return withoutEmoji(plainText(heading)).replace(/[!.:]+$/, '')
}

/**
 * Picks a link the same way on every PR: by its text when that's words, otherwise by
 * host and first folder, since the rest of a URL often holds the PR's number.
 */
function stableSelector(link: ExtractedLink): Omit<LinkSelector, 'label'> {
  if (!isUrlText(link)) return { textIncludes: link.text }
  const url = new URL(link.url)
  const folder = url.pathname.split('/').filter(Boolean)[0]
  return { urlIncludes: folder ? `${url.host}/${folder}/` : url.host }
}

/** A starting point for a rule made from a comment. The user still checks every field. */
export function draftRule(comment: Pick<ConvEvent, 'body' | 'actor'>, repo: string): RuleDraft {
  const body = comment.body ?? ''
  const marker =
    /<!--[\s\S]*?-->/.exec(body)?.[0] ??
    body
      .split('\n')
      .map(line => line.trim())
      .find(Boolean) ??
    ''
  const label = draftLabel(body)
  const seen = new Set<string>()
  const links = extractLinks(body)
    .filter(link => !seen.has(link.url) && seen.add(link.url))
    .map((link, i): DraftLink => ({
      text: link.text,
      url: link.url,
      picked: i === 0,
      label: isUrlText(link) ? '' : link.text,
      selector: stableSelector(link),
    }))
  return { label, repo, author: comment.actor?.login ?? '', marker, links }
}

/** A saved rule back in the form's shape, to change it. Its links have no comment to show. */
export function draftFromRule(rule: LinkRule): RuleDraft {
  return {
    label: rule.label,
    repo: rule.repo,
    author: rule.author,
    marker: rule.marker,
    links: rule.links.map(({ label, ...selector }) => ({
      text: selector.textIncludes ?? selector.urlIncludes ?? '',
      url: '',
      picked: true,
      label: label ?? '',
      selector,
    })),
  }
}

/** What a selector looks for, trimmed, or null when it says nothing. */
function cleanSelector({ textIncludes, urlIncludes }: Omit<LinkSelector, 'label'>): Omit<LinkSelector, 'label'> | null {
  const text = textIncludes?.trim()
  const url = urlIncludes?.trim()
  if (!text && !url) return null
  return { ...(text ? { textIncludes: text } : {}), ...(url ? { urlIncludes: url } : {}) }
}

/** Null when there's nothing to save: no name, marker, author, or picked link that says what it matches. */
export function ruleFromDraft(draft: RuleDraft, id: string): LinkRule | null {
  const picked = draft.links.filter(link => link.picked)
  const links = picked.flatMap(link => {
    const selector = cleanSelector(link.selector)
    return selector ? [{ label: link.label.trim() || null, ...selector }] : []
  })
  const label = draft.label.trim()
  const marker = draft.marker.trim()
  if (!label || !marker || !draft.author || !links.length || links.length < picked.length) return null
  return { id, label, repo: draft.repo, author: draft.author, marker, links }
}
