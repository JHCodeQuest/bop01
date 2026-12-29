export type Move = 'bop' | 'twist' | 'pull' | 'flick';

export const ALL_MOVES: readonly Move[] = ['bop', 'twist', 'pull', 'flick'];

export type GameMode = 'daily' | 'practice';

export type GamePhase =
  | 'idle'
  | 'watching'
  | 'playing'
  | 'attempt_failed'
  | 'won'
  | 'lost';

export interface AttemptRecord {
  reached: number;
  won: boolean;
  timedOut?: boolean;
}

export interface DailyRunState {
  dateStr: string;
  hardMode: boolean;
  attempts: AttemptRecord[];
  status: 'idle' | 'in_progress' | 'won' | 'lost';
  winTimeMs: number | null;
}

export interface LifetimeStats {
  played: number;
  won: number;
  currentStreak: number;
  maxStreak: number;
  lastCompletedDate: string | null;
  distribution: Record<'1' | '2' | '3' | '4' | '5' | 'X', number>;
}

export interface FeatureIdea {
  id: string;
  category: 'New Move' | 'Game Mode' | 'Sound / Look' | 'Other';
  title: string;
  details: string;
  createdAt: string;
}

export interface A11ySettings {
  voiceCallouts: boolean;
  highContrast: boolean;
  slowPlayback: boolean;
  reducedMotion: boolean;
  haptics: boolean;
}
