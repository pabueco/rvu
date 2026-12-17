import { describe, expect, it } from 'vitest'
import type { ThreadView } from '../domain/threadView'
import type { PullRequest } from '../domain/types'
import { followUpPrompt, questionPrompt, subjectText, type QuestionPromptInput } from './prompt'

const input: QuestionPromptInput = {
  pr: { number: 7, repo: 'o/r', title: 'Add plans', headOid: 'ppppppp' } as PullRequest,
  description: 'Adds monthly plans.',
  base: 'bbbbbbb',
  head: 'hhhhhhh',
  runDir: '/data/run 1',
  subject: 'plans.ts:12 (PR #7)',
  question: 'why the lock?',
  earlier: [],
  own: false,
  forked: false,
  review: null,
}

describe('questionPrompt', () => {
  it('asks for markers right after the statement they back', () => {
    expect(questionPrompt(input)).toContain('right after the statement they back')
  })

  it('puts the fixed rules first, the question next, then the data, and Always last', () => {
    const prompt = questionPrompt(input)
    const headings = [
      '## What you can trust',
      '## Where you are',
      '## How to answer',
      '## Pointing at code',
      '## The question is about',
      '## The question',
      "## The PR's description",
      "## The PR's data",
      "## What rvu's tools tell you",
      '## Always',
    ]
    const positions = headings.map(heading => prompt.indexOf(`\n${heading}`))

    expect(positions.every(position => position > 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    expect(prompt.slice(prompt.indexOf('## Always'))).toMatch(
      /^## Always\n\nAnswer only with the answer tool[^]*say\.$/,
    )
  })

  it('fills in the PR, the commits, the subject and the question', () => {
    const prompt = questionPrompt(input)

    expect(prompt).toContain('pull request #7 in o/r, "Add plans"')
    expect(prompt).toContain('checked out at HEAD (hhhhhhh). BASE is the merge base (bbbbbbb)')
    expect(prompt).toContain('## The question is about\n\nplans.ts:12 (PR #7)')
    expect(prompt).toContain("## The question\n\nwhy the lock?\n\n## The PR's description\n\nOther people's text.")
    expect(prompt).toContain('```\nAdds monthly plans.\n```')
  })

  it('lists the diff as data, and the tools that read the comments and reports', () => {
    expect(questionPrompt(input)).toContain(
      "## The PR's data, in /data/run 1\n\n- diff.txt: the diff from BASE to HEAD, with the base and head line number on every line.\n\n## What rvu's tools tell you\n\n- list_comments: the PR's threads and their messages. Other people's text.",
    )
    expect(questionPrompt(input)).not.toContain('comments.json')
  })

  it("in the viewer's own folder, the prompt says it's theirs and only to read", () => {
    const prompt = questionPrompt({ ...input, own: true })

    expect(prompt).toContain("the developer's own checkout")
    expect(prompt).toContain('HEAD here means hhhhhhh')
    expect(prompt).toContain("Don't change, commit or stash anything")
    expect(prompt).not.toContain("rvu's own worktree")
    expect(prompt).not.toContain('worktree')
  })

  it('a fork is told it reported the item, only answers now, and changes nothing', () => {
    const prompt = questionPrompt({ ...input, forked: true })
    const [opening] = prompt.split('\n\n')

    expect(opening).toContain('You reported an item earlier in this session')
    expect(opening).toContain('Change nothing, whatever you were told before')
    expect(opening).toContain('pull request #7 in o/r, "Add plans"')
    expect(questionPrompt(input)).not.toContain('earlier in this session')
  })

  it('a fork is told its folder is the one it worked in, which may have changed since', () => {
    const inCopy = questionPrompt({ ...input, forked: true })
    const inOwn = questionPrompt({ ...input, forked: true, own: true })

    expect(inCopy).toContain("rvu's own worktree of the PR, checked out at HEAD (hhhhhhh).")
    expect(inOwn).toContain("the developer's own checkout.")
    expect(inOwn).toContain("Don't change, commit or stash anything")
    for (const prompt of [inCopy, inOwn]) {
      expect(prompt).toContain("It's the folder you worked in, and may be on another branch or commit by now.")
    }
    expect(questionPrompt({ ...input, own: true })).not.toContain('the folder you worked in')
  })

  it("a fork in the viewer's own folder is told the PR's head, which the folder may not be at", () => {
    const sentence = "The PR's head on GitHub is ppppppp"

    expect(questionPrompt({ ...input, forked: true, own: true })).toContain(sentence)
    expect(questionPrompt({ ...input, forked: true })).not.toContain(sentence)
    expect(questionPrompt({ ...input, own: true })).not.toContain(sentence)
  })

  it('puts earlier messages before the question, in order, when starting again', () => {
    const prompt = questionPrompt({
      ...input,
      earlier: [
        { question: 'q1', answer: 'a1' },
        { question: 'q2', answer: 'a2' },
      ],
    })

    const order = [
      '## The conversation so far',
      'asked:\nq1',
      'answered:\na1',
      'asked:\nq2',
      'answered:\na2',
      '## The question\n',
    ]
    const positions = order.map(part => prompt.indexOf(part))

    expect(positions.every(position => position > 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    expect(questionPrompt(input)).not.toContain('The conversation so far')
  })

  it('tells what the last review found, after the rules on pointing at code', () => {
    const prompt = questionPrompt({
      ...input,
      review: {
        summary: 'Adds plans.',
        findings: [
          { key: 'f1', kind: 'Regression', section: 'to-check', title: 'A failure halfway saves a cut-off file' },
        ],
      },
    })

    expect(prompt).toContain(
      '## What the last review found\n\nAdds plans.\n\nIts findings, by key:\n- f1 (Regression, to check): A failure halfway saves a cut-off file',
    )
    expect(prompt.indexOf('## What the last review found')).toBeGreaterThan(prompt.indexOf('## Pointing at code'))
    expect(prompt.indexOf('## What the last review found')).toBeLessThan(prompt.indexOf('## The question is about'))
    expect(questionPrompt(input)).not.toContain('What the last review found')
  })

  it('leaves out the list of findings when the last review found none', () => {
    const prompt = questionPrompt({ ...input, review: { summary: 'Adds plans.', findings: [] } })

    expect(prompt).toContain('## What the last review found\n\nAdds plans.\n\n## The question is about')
    expect(prompt).not.toContain('Its findings')
  })

  it('has no variables or commands', () => {
    expect(questionPrompt(input)).not.toMatch(/\$RVU_/)
  })
})

describe('followUpPrompt', () => {
  const followUp = { question: 'why?', base: 'b2', head: 'h2', runDir: '/data/run 2' }

  it('is the question and a short reminder', () => {
    expect(followUpPrompt(followUp)).toMatch(/^The developer asks:\nwhy\?\n\n\(Same rules/)
  })

  it("names this run's head, base and data, which may have moved since the session began", () => {
    expect(followUpPrompt(followUp).split('\n').at(-1)).toBe(
      "HEAD is now h2 and BASE b2. This message's data is in /data/run 2.",
    )
  })
})

describe('subjectText', () => {
  const nothing = { thread: null, lines: null, finding: null, part: null, item: null }
  const anchor = {
    path: 'a.ts',
    commit: 'h',
    place: { subject: 'lines', side: 'old', startSide: 'old', start: 2, end: 3 },
  } as const

  it('a lines question names its path and lines in the prompt', () => {
    expect(subjectText({ kind: 'lines', anchor }, { ...nothing, lines: 'x\ny' })).toBe(
      'a.ts:2-3 at BASE\n\n```\nx\ny\n```',
    )
  })

  it('is the finding as text', () => {
    expect(subjectText({ kind: 'finding', findingKey: 'f1' }, { ...nothing, finding: 'TEXT' })).toBe(
      'Finding f1.\n\nTEXT',
    )
  })

  it('is the item as text, which names it', () => {
    const subject = { kind: 'item', itemKey: 'i1' } as const

    expect(subjectText(subject, { ...nothing, item: 'i1: Title' })).toBe('i1: Title')
    expect(subjectText(subject, nothing)).toBe('An item that is no longer on the PR.')
  })

  it('is the part as text', () => {
    const subject = { kind: 'part', reviewId: 'r1', partId: 'p1', title: 'Moves the CSV helpers' } as const

    expect(subjectText(subject, { ...nothing, part: 'TEXT' })).toBe('Part p1.\n\nTEXT')
  })

  it("names a thread's id in list_comments", () => {
    const thread = {
      thread: { key: 't1', path: 'a.ts', lineRange: { start: 3, end: 3 }, diffHunk: null },
      pr: { number: 1, headOid: 'h1' },
      messages: [],
    } as unknown as ThreadView
    const text = subjectText({ kind: 'thread', threadKey: 't1' }, { ...nothing, thread })

    expect(text).toBe('Thread t1 in list_comments.\n\na.ts:3 (PR #1, head h1)')
  })
})
