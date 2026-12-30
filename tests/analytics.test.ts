import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAnalyticsTracker,
  isLocalHostname,
  sanitizeGoatcounterCode,
} from '../src/analytics/tracker.ts';

function createFreshDocument(): Document {
  return document.implementation.createHTMLDocument('BOP//01 Test');
}

describe('isLocalHostname', () => {
  it('returns true for local hostnames, empty hosts, .local domains, and file: protocol', () => {
    expect(isLocalHostname('localhost')).toBe(true);
    expect(isLocalHostname('LOCALHOST')).toBe(true);
    expect(isLocalHostname('127.0.0.1')).toBe(true);
    expect(isLocalHostname('::1')).toBe(true);
    expect(isLocalHostname('[::1]')).toBe(true);
    expect(isLocalHostname('')).toBe(true);
    expect(isLocalHostname('macbook.local')).toBe(true);
    expect(isLocalHostname('example.com', 'file:')).toBe(true);
    expect(isLocalHostname('', 'file:')).toBe(true);
  });

  it('returns false for public production hostnames over https', () => {
    expect(isLocalHostname('jhcodequest.github.io', 'https:')).toBe(false);
    expect(isLocalHostname('bop01.pages.dev', 'https:')).toBe(false);
  });
});

describe('sanitizeGoatcounterCode', () => {
  it('accepts valid site codes and normalizes pasted URLs or suffixes', () => {
    expect(sanitizeGoatcounterCode('bop01')).toBe('bop01');
    expect(sanitizeGoatcounterCode('  BOP-01  ')).toBe('bop-01');
    expect(sanitizeGoatcounterCode('bop01.goatcounter.com')).toBe('bop01');
    expect(sanitizeGoatcounterCode('https://bop01.goatcounter.com')).toBe('bop01');
    expect(sanitizeGoatcounterCode('https://BOP-01.goatcounter.com/')).toBe('bop-01');
  });

  it('rejects empty strings and invalid/unsafe characters', () => {
    expect(sanitizeGoatcounterCode('')).toBeNull();
    expect(sanitizeGoatcounterCode('   ')).toBeNull();
    expect(sanitizeGoatcounterCode('-leading-dash')).toBeNull();
    expect(sanitizeGoatcounterCode('bad/path')).toBeNull();
    expect(sanitizeGoatcounterCode('bad"onload="x')).toBeNull();
    expect(sanitizeGoatcounterCode('https://evil.com/count')).toBeNull();
    expect(sanitizeGoatcounterCode('a'.repeat(64))).toBeNull();
  });
});

describe('createAnalyticsTracker', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('injects GoatCounter script once (idempotent) on non-local host', () => {
    const doc = createFreshDocument();
    const tracker = createAnalyticsTracker(
      { goatcounterCode: 'bop01', cloudflareBeaconToken: '' },
      { doc, hostname: 'jhcodequest.github.io', protocol: 'https:' },
    );

    expect(tracker.isEnabled()).toBe(true);

    tracker.init();
    tracker.init();

    const scripts = doc.querySelectorAll('script');
    expect(scripts).toHaveLength(1);

    const gcScript = scripts[0];
    expect(gcScript.async).toBe(true);
    expect(gcScript.getAttribute('data-goatcounter')).toBe(
      'https://bop01.goatcounter.com/count',
    );
    expect(gcScript.getAttribute('src')).toBe('https://gc.zgo.at/count.js');
  });

  it('injects Cloudflare Web Analytics beacon script when valid token is configured', () => {
    const doc = createFreshDocument();
    const tracker = createAnalyticsTracker(
      {
        goatcounterCode: '',
        cloudflareBeaconToken: '  test-cf-token-1234  ',
      },
      { doc, hostname: 'jhcodequest.github.io', protocol: 'https:' },
    );

    expect(tracker.isEnabled()).toBe(true);

    tracker.init();
    tracker.init();

    const scripts = doc.querySelectorAll('script');
    expect(scripts).toHaveLength(1);

    const cfScript = scripts[0];
    expect(cfScript.defer).toBe(true);
    expect(cfScript.getAttribute('src')).toBe(
      'https://static.cloudflareinsights.com/beacon.min.js',
    );
    expect(cfScript.getAttribute('data-cf-beacon')).toBe(
      '{"token":"test-cf-token-1234"}',
    );
  });

  it('injects nothing on localhost or when config is empty', () => {
    const localDoc = createFreshDocument();
    const localTracker = createAnalyticsTracker(
      {
        goatcounterCode: 'bop01',
        cloudflareBeaconToken: 'test-cf-token-1234',
      },
      { doc: localDoc, hostname: 'localhost', protocol: 'http:' },
    );

    expect(localTracker.isEnabled()).toBe(false);
    localTracker.init();
    expect(localDoc.querySelectorAll('script')).toHaveLength(0);

    const emptyDoc = createFreshDocument();
    const emptyTracker = createAnalyticsTracker(
      { goatcounterCode: '', cloudflareBeaconToken: '' },
      { doc: emptyDoc, hostname: 'jhcodequest.github.io', protocol: 'https:' },
    );

    expect(emptyTracker.isEnabled()).toBe(false);
    emptyTracker.init();
    expect(emptyDoc.querySelectorAll('script')).toHaveLength(0);
  });

  it('tracks events via win.goatcounter.count when enabled', () => {
    const doc = createFreshDocument();
    const countSpy = vi.fn();
    const fakeWin = {
      goatcounter: { count: countSpy },
    } as unknown as Window & {
      goatcounter?: {
        count?: (vars: { path: string; title?: string; event?: boolean }) => void;
      };
    };

    const tracker = createAnalyticsTracker(
      { goatcounterCode: 'bop01', cloudflareBeaconToken: '' },
      {
        doc,
        win: fakeWin,
        hostname: 'jhcodequest.github.io',
        protocol: 'https:',
      },
    );

    tracker.track('daily-win');

    expect(countSpy).toHaveBeenCalledTimes(1);
    expect(countSpy).toHaveBeenCalledWith({
      path: 'event/daily-win',
      title: 'daily-win',
      event: true,
    });
  });

  it('no-ops on localhost, when win.goatcounter is missing, and catches exceptions safely', () => {
    const doc = createFreshDocument();
    const localCountSpy = vi.fn();
    const localWin = {
      goatcounter: { count: localCountSpy },
    } as unknown as Window & {
      goatcounter?: {
        count?: (vars: { path: string; title?: string; event?: boolean }) => void;
      };
    };

    const localTracker = createAnalyticsTracker(
      { goatcounterCode: 'bop01', cloudflareBeaconToken: '' },
      {
        doc,
        win: localWin,
        hostname: '127.0.0.1',
        protocol: 'http:',
      },
    );
    localTracker.track('daily-win');
    expect(localCountSpy).not.toHaveBeenCalled();

    const missingTracker = createAnalyticsTracker(
      { goatcounterCode: 'bop01', cloudflareBeaconToken: '' },
      {
        doc,
        win: {} as Window,
        hostname: 'jhcodequest.github.io',
        protocol: 'https:',
      },
    );
    expect(() => missingTracker.track('daily-win')).not.toThrow();

    const throwingWin = {
      goatcounter: {
        count: () => {
          throw new Error('Blocked by adblocker');
        },
      },
    } as unknown as Window & {
      goatcounter?: {
        count?: (vars: { path: string; title?: string; event?: boolean }) => void;
      };
    };
    const throwingTracker = createAnalyticsTracker(
      { goatcounterCode: 'bop01', cloudflareBeaconToken: '' },
      {
        doc,
        win: throwingWin,
        hostname: 'jhcodequest.github.io',
        protocol: 'https:',
      },
    );
    expect(() => throwingTracker.track('daily-win')).not.toThrow();
  });
});
