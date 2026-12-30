export type AnalyticsEventName =
  | 'daily-start'
  | 'daily-hard-start'
  | 'daily-win'
  | 'daily-loss'
  | 'share-copy'
  | 'feature-idea-open'
  | 'a11y-open';

export interface AnalyticsConfig {
  goatcounterCode: string;
  cloudflareBeaconToken: string;
}

export interface AnalyticsTracker {
  init(): void;
  track(event: AnalyticsEventName): void;
  isEnabled(): boolean;
}

type GoatCounterWindow = Window & {
  goatcounter?: {
    count?: (vars: { path: string; title?: string; event?: boolean }) => void;
  };
};

const GOATCOUNTER_SCRIPT_SRC = 'https://gc.zgo.at/count.js';
const CLOUDFLARE_SCRIPT_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';
const GOATCOUNTER_CODE_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
const CLOUDFLARE_TOKEN_RE = /^[a-zA-Z0-9_-]{8,128}$/;

/**
 * Returns true when running in local development or via file:// so analytics stay disabled.
 */
export function isLocalHostname(hostname: string, protocol?: string): boolean {
  const normalizedProtocol = (protocol ?? '').trim().toLowerCase();
  if (normalizedProtocol === 'file:') {
    return true;
  }

  const normalizedHost = hostname.trim().toLowerCase();
  if (!normalizedHost) {
    return true;
  }

  if (
    normalizedHost === 'localhost' ||
    normalizedHost === '127.0.0.1' ||
    normalizedHost === '::1' ||
    normalizedHost === '[::1]' ||
    normalizedHost.endsWith('.local')
  ) {
    return true;
  }

  return false;
}

/**
 * Normalizes and validates a GoatCounter site code to prevent script URL injection.
 */
export function sanitizeGoatcounterCode(code: string): string | null {
  const trimmed = code.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }

  const stripped = trimmed
    .replace(/^https?:\/\//, '')
    .replace(/\.goatcounter\.com\/?$/, '')
    .replace(/\/+$/, '');

  return GOATCOUNTER_CODE_RE.test(stripped) ? stripped : null;
}

function sanitizeCloudflareToken(token: string): string | null {
  const trimmed = token.trim();
  return CLOUDFLARE_TOKEN_RE.test(trimmed) ? trimmed : null;
}

/**
 * Creates a cookie-free, $0 analytics tracker supporting GoatCounter and Cloudflare Web Analytics.
 */
export function createAnalyticsTracker(
  config: AnalyticsConfig,
  env?: {
    doc?: Document;
    win?: GoatCounterWindow;
    hostname?: string;
    protocol?: string;
  },
): AnalyticsTracker {
  const win: GoatCounterWindow | undefined =
    env?.win ?? (typeof window !== 'undefined' ? (window as GoatCounterWindow) : undefined);
  const doc: Document | undefined =
    env?.doc ?? (typeof document !== 'undefined' ? document : undefined);

  let hostname = env?.hostname ?? '';
  let protocol = env?.protocol ?? '';
  if (env?.hostname === undefined || env?.protocol === undefined) {
    try {
      if (env?.hostname === undefined) {
        hostname = win?.location?.hostname ?? '';
      }
      if (env?.protocol === undefined) {
        protocol = win?.location?.protocol ?? '';
      }
    } catch {
      // Ignore restricted location access.
    }
  }

  const gcCode = sanitizeGoatcounterCode(config.goatcounterCode);
  const cfToken = sanitizeCloudflareToken(config.cloudflareBeaconToken);
  const enabled =
    !isLocalHostname(hostname, protocol) &&
    (gcCode !== null || cfToken !== null);

  let initialized = false;

  return {
    isEnabled(): boolean {
      return enabled;
    },

    init(): void {
      if (!enabled || initialized || !doc) {
        return;
      }

      const target = doc.head ?? doc.body;
      if (!target) {
        return;
      }

      initialized = true;

      try {
        if (
          gcCode &&
          !doc.querySelector(`script[src="${GOATCOUNTER_SCRIPT_SRC}"]`)
        ) {
          const gcScript = doc.createElement('script');
          gcScript.async = true;
          gcScript.setAttribute(
            'data-goatcounter',
            `https://${gcCode}.goatcounter.com/count`,
          );
          gcScript.src = GOATCOUNTER_SCRIPT_SRC;
          target.appendChild(gcScript);
        }

        if (
          cfToken &&
          !doc.querySelector(`script[src="${CLOUDFLARE_SCRIPT_SRC}"]`)
        ) {
          const cfScript = doc.createElement('script');
          cfScript.defer = true;
          cfScript.src = CLOUDFLARE_SCRIPT_SRC;
          cfScript.setAttribute(
            'data-cf-beacon',
            JSON.stringify({ token: cfToken }),
          );
          target.appendChild(cfScript);
        }
      } catch {
        // Never allow blocked or restricted DOM environments to disrupt gameplay.
      }
    },

    track(event: AnalyticsEventName): void {
      if (!enabled) {
        return;
      }

      const countFn = win?.goatcounter?.count;
      if (typeof countFn !== 'function') {
        return;
      }

      try {
        countFn({
          path: `event/${event}`,
          title: event,
          event: true,
        });
      } catch {
        // Never allow adblockers or offline errors to disrupt gameplay.
      }
    },
  };
}
