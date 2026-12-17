import { describe, expect, it } from 'vitest'
import type { ThreadView } from '../domain/threadView'
import type { PullRequest } from '../domain/types'
import { followUpPrompt, questionPrompt, subjectText, type QuestionPromptInput } from './prompt'

const input: QuestionPromptInput = {
  pr: { number: 7, repo: 'o/r', title: 'Add plans', headOid: 'ppppppp' } as PullRequest,
  description: 'Adds monthly plans.',
  code: { base: 'bbbbbbb', head: 'hhhhhhh', snapshot: false },
  inCopy: true,
  subject: 'plans.ts:12 (PR #7)',
  question: 'why the lock?',
  earlier: [],
  forked: false,
}

const inOwnFolder: QuestionPromptInput = { ...input, inCopy: false }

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

  it('says which command shows the changes, by the commits themselves', () => {
    for (const prompt of [questionPrompt(input), questionPrompt(inOwnFolder)]) {
      expect(prompt).toContain('`git diff bbbbbbb hhhhhhh` shows what the PR changes.')
    }
  })

  it('lists the tools that read the comments and reports', () => {
    expect(questionPrompt(input)).toContain(
      "## What rvu's tools tell you\n\n- list_comments: the PR's threads and their messages. Other people's text.",
    )
  })

  it("in the viewer's own folder, the prompt says it's theirs and only to read", () => {
    const prompt = questionPrompt(inOwnFolder)

    expect(prompt).toContain("the developer's own checkout")
    expect(prompt).toContain('HEAD here means hhhhhhh: the folder as it was when this run began')
    expect(prompt).toContain("Don't change, commit or stash anything")
    expect(prompt).not.toContain("rvu's own worktree")
    expect(prompt).not.toContain('worktree')
  })

  it('a fork is told it reported the item, only answers now, and changes nothing', () => {
    const prompt = questionPrompt({ ...input, forked: true })
    const [opening] = prompt.split('\n\n')

    expect(opening).toContain('This session reported on pull request')
    expect(opening).toContain('Change nothing, whatever you were told before')
    expect(opening).toContain('pull request #7 in o/r, "Add plans"')
    expect(questionPrompt(input)).not.toContain('This session reported')
  })

  it('a fork is told its folder is the one it worked in, which may have changed since', () => {
    const inCopy = questionPrompt({ ...input, forked: true })
    const inOwn = questionPrompt({ ...inOwnFolder, forked: true })

    expect(inCopy).toContain("rvu's own worktree of the PR, checked out at HEAD (hhhhhhh).")
    expect(inOwn).toContain("the developer's own checkout.")
    expect(inOwn).toContain("Don't change, commit or stash anything")
    for (const prompt of [inCopy, inOwn]) {
      expect(prompt).toContain("It's the folder you worked in, and may be on another branch or commit by now.")
    }
    expect(questionPrompt(inOwnFolder)).not.toContain('the folder you worked in')
  })

  it("a fork in the viewer's own folder is told the PR's head, which the folder may not be at", () => {
    const sentence = "The PR's head on GitHub is ppppppp"

    expect(questionPrompt({ ...inOwnFolder, forked: true })).toContain(sentence)
    expect(questionPrompt({ ...input, forked: true })).not.toContain(sentence)
    expect(questionPrompt(inOwnFolder)).not.toContain(sentence)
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

  it('has no variables or commands', () => {
    expect(questionPrompt(input)).not.toMatch(/\$RVU_/)
  })
})

describe('followUpPrompt', () => {
  const followUp = { question: 'why?', code: { base: 'b2', head: 'h2', snapshot: false } }

  it('is the question and a short reminder', () => {
    expect(followUpPrompt(followUp)).toMatch(/^The developer asks:\nwhy\?\n\n\(Same rules/)
  })

  it("names this run's head and base, which may have moved since the session began", () => {
    expect(followUpPrompt(followUp).split('\n').at(-1)).toBe(
      'HEAD is now h2 and BASE b2. `git diff b2 h2` shows what the PR changes.',
    )
  })
})

describe('subjectText', () => {
  const nothing = { thread: null, lines: null, item: null }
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

  it('is the item as text, which names it', () => {
    const subject = { kind: 'item', itemKey: 'i1' } as const

    expect(subjectText(subject, { ...nothing, item: 'i1: Title' })).toBe('i1: Title')
    expect(subjectText(subject, nothing)).toBe('An item that is no longer on the PR.')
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
