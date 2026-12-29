export const APP_CONFIG = {
  appName: 'BOP//01',
  epochDate: '2026-12-29',
  sequenceLength: 10,
  maxAttempts: 5,
  hardMoveMs: 2000,
  playbackStepMs: 620,
  playbackActiveMs: 400,
  debounceMs: 80,
  deployUrl: '',
  feedback: {
    githubRepo: '',
    email: '',
    formUrl: '',
  },
} as const;
