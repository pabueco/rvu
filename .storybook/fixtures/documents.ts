import type { DocumentEntry } from '@core/documents/documents'
import { daysAgo, minutesAgo } from './time'

/** Markdown files the viewer has opened, in the stand-in home folder. The README hasn't been read, so it has no title yet. */
export const documents: DocumentEntry[] = [
  {
    id: 'doc-rate-limit',
    path: '/Users/you/dev/acme/api/docs/plans/export-rate-limit.md',
    title: 'Rate-limit the export endpoint',
    addedAt: daysAgo(1),
    openedAt: minutesAgo(3),
  },
  {
    id: 'doc-onboarding',
    path: '/Users/you/notes/plans/onboarding.md',
    title: 'Onboarding rewrite',
    addedAt: daysAgo(6),
    openedAt: daysAgo(2),
  },
  {
    id: 'doc-readme',
    path: '/Users/you/dev/acme/api/README.md',
    title: null,
    addedAt: daysAgo(20),
    openedAt: daysAgo(7),
  },
]
