import { describe, expect, it } from 'vitest';
// @ts-expect-error Node built-in used only in Vitest test runner (@types/node not installed)
import { existsSync, readFileSync, statSync } from 'node:fs';
// @ts-expect-error Node built-in used only in Vitest test runner (@types/node not installed)
import { dirname, resolve } from 'node:path';
// @ts-expect-error Node built-in used only in Vitest test runner (@types/node not installed)
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

interface ManifestIcon {
  src: string;
  sizes?: string;
  type?: string;
  purpose?: string;
}

interface WebManifest {
  name?: string;
  short_name?: string;
  description?: string;
  start_url?: string;
  scope?: string;
  display?: string;
  orientation?: string;
  background_color?: string;
  theme_color?: string;
  icons?: ManifestIcon[];
}

describe('PWA manifest (public/manifest.webmanifest)', () => {
  it('parses cleanly with standalone metadata and existing icon files on disk', () => {
    const manifestPath = resolve(ROOT, 'public/manifest.webmanifest');
    expect(existsSync(manifestPath)).toBe(true);

    const raw = readFileSync(manifestPath, 'utf8');
    const manifest = JSON.parse(raw) as WebManifest;

    expect(manifest.name).toBe('BOP//01 — Daily Tactile Memory Game');
    expect(manifest.short_name).toBe('BOP//01');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.orientation).toBe('portrait');
    expect(manifest.theme_color).toBe('#f5f4ef');
    expect(manifest.background_color).toBe('#ecebe6');
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons?.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons ?? []) {
      const relative = icon.src.replace(/^\.\//, '').replace(/^\//, '');
      const iconPath = resolve(ROOT, 'public', relative);
      expect(existsSync(iconPath), `Missing icon file for ${icon.src}`).toBe(true);
      expect(statSync(iconPath).size).toBeGreaterThan(0);
    }

    const iconSrcs = (manifest.icons ?? []).map((icon) => icon.src);
    expect(iconSrcs).toContain('./icon-192.png');
    expect(iconSrcs).toContain('./icon-512.png');
    expect(iconSrcs).toContain('./favicon.svg');
  });
});

describe('PWA meta tags (index.html)', () => {
  it('links manifest, apple-touch-icon, and mobile web app metadata', () => {
    const html = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
    const doc = new DOMParser().parseFromString(html, 'text/html');

    const manifestLink = doc.querySelector('link[rel="manifest"]');
    expect(manifestLink?.getAttribute('href')).toBe('./manifest.webmanifest');

    const appleIcon = doc.querySelector('link[rel="apple-touch-icon"]');
    expect(appleIcon?.getAttribute('sizes')).toBe('192x192');
    expect(appleIcon?.getAttribute('href')).toBe('./icon-192.png');

    expect(
      doc.querySelector('meta[name="mobile-web-app-capable"]')?.getAttribute('content'),
    ).toBe('yes');
    expect(
      doc.querySelector('meta[name="apple-mobile-web-app-capable"]')?.getAttribute('content'),
    ).toBe('yes');
    expect(
      doc
        .querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')
        ?.getAttribute('content'),
    ).toBe('default');
    expect(
      doc.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute('content'),
    ).toBe('BOP//01');
  });
});

describe('Mobile touch armor (src/styles/hardware.css)', () => {
  it('disables pull-to-refresh overscroll and double-tap zoom while keeping .hw-control touch-action: none', () => {
    const css = readFileSync(resolve(ROOT, 'src/styles/hardware.css'), 'utf8');

    const htmlBodyMatch = css.match(/html,\s*body\s*\{([^}]*)\}/);
    expect(htmlBodyMatch).not.toBeNull();
    const htmlBodyRules = htmlBodyMatch?.[1] ?? '';
    expect(htmlBodyRules).toMatch(/overscroll-behavior:\s*none\s*;/);
    expect(htmlBodyRules).toMatch(/overscroll-behavior-y:\s*none\s*;/);

    const buttonMatch = css.match(/(?:^|\n)button\s*\{([^}]*)\}/);
    expect(buttonMatch).not.toBeNull();
    expect(buttonMatch?.[1] ?? '').toMatch(/touch-action:\s*manipulation\s*;/);

    const hwControlMatch = css.match(/\.hw-control\s*\{([^}]*)\}/);
    expect(hwControlMatch).not.toBeNull();
    expect(hwControlMatch?.[1] ?? '').toMatch(/touch-action:\s*none\s*;/);

    expect(css.indexOf('.hw-control')).toBeGreaterThan(css.indexOf('button {'));
  });
});
