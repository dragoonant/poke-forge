/**
 * Single source of truth for the live release badge shown on the Title Screen (KB Rule 42).
 * Keep `version` synced with `package.json` and update `title` to summarize the major change.
 */
export const RELEASE = {
  version: '0.2.0',
  title: 'AI Overhaul',
} as const;
