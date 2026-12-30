export const APP_CONFIG = {
  appName: 'BOP//01',
  epochDate: '29/12/2026',
  sequenceLength: 10,
  maxAttempts: 5,
  hardMoveMs: 2000,
  playbackStepMs: 620,
  playbackActiveMs: 400,
  debounceMs: 80,
  deployUrl: 'https://jhcodequest.github.io/bop01/',
  feedback: {
    githubRepo: 'JHCodeQuest/bop01',
    email: '',
    formUrl: '',
  },
  analytics: {
    goatcounterCode: import.meta.env.VITE_GOATCOUNTER_CODE ?? '',
    cloudflareBeaconToken: import.meta.env.VITE_CF_BEACON_TOKEN ?? '',
  },
} as const;
