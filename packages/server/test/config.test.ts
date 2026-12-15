import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/admin/config';

const base = {
  OIDC_ISSUER: 'https://auth.example/auth/v1',
  OIDC_CLIENT_ID: 'zeitlinie',
  OIDC_CLIENT_SECRET: 'geheim',
  OIDC_REDIRECT_URL: 'https://zeit.vpn/admin/auth/callback',
  ADMIN_ALLOWED: 'a@b.de',
};

describe('loadConfig', () => {
  it('nennt alle fehlenden Variablen auf einmal', () => {
    const { OIDC_ISSUER, ADMIN_ALLOWED, ...rest } = base;
    void OIDC_ISSUER; void ADMIN_ALLOWED;
    expect(() => loadConfig(rest, '/x')).toThrow(ConfigError);
    try {
      loadConfig(rest, '/x');
    } catch (e) {
      expect((e as Error).message).toContain('OIDC_ISSUER');
      expect((e as Error).message).toContain('ADMIN_ALLOWED');
    }
  });

  it('verlangt für OIDC_ISSUER eine https-URL und nennt das Problem gesammelt, ohne Werte', () => {
    for (const bad of ['http://auth.example/v1', 'auth.example', 'ftp://auth.example']) {
      let msg = '';
      try {
        loadConfig({ ...base, OIDC_ISSUER: bad, ADMIN_ALLOWED: '' }, '/x');
      } catch (e) {
        expect(e).toBeInstanceOf(ConfigError);
        msg = (e as Error).message;
      }
      expect(msg).toContain('OIDC_ISSUER');
      expect(msg).toContain('https');
      expect(msg).toContain('ADMIN_ALLOWED');
      expect(msg).not.toContain(bad);
    }
    expect(loadConfig({ ...base, OIDC_ISSUER: 'https://auth.example:8443/realm' }, '/x').oidc.issuer).toBe(
      'https://auth.example:8443/realm',
    );
  });

  it('leitet Origin und secureCookie aus der Redirect-URL ab', () => {
    const c = loadConfig(base, '/x');
    expect(c.origin).toBe('https://zeit.vpn');
    expect(c.secureCookie).toBe(true);
    expect(c.oidc.allowInsecureHttp).toBe(false);
    const h = loadConfig({ ...base, OIDC_REDIRECT_URL: 'http://localhost:8787/admin/auth/callback' }, '/x');
    expect(h.secureCookie).toBe(false);
    expect(h.origin).toBe('http://localhost:8787');
  });

  it('lehnt falschen Redirect-Pfad ab', () => {
    expect(() => loadConfig({ ...base, OIDC_REDIRECT_URL: 'https://zeit.vpn/cb' }, '/x')).toThrow(/OIDC_REDIRECT_URL/);
  });

  it('liest ADMIN_ALLOWED', () => {
    const c = loadConfig({ ...base, ADMIN_ALLOWED: 'A@B.de, sub:42' }, '/x');
    expect(c.allowed).toEqual([{ email: 'a@b.de' }, { sub: '42' }]);
  });

  it('löst Standardpfade ab cwd auf und setzt Standardwerte', () => {
    const c = loadConfig(base, '/work');
    expect(c.dbPath).toBe('/work/out/db/zeitlinie.db');
    expect(c.publicDir).toBe('/work/out/public');
    expect(c.viewerDist).toBe('/work/packages/viewer/dist');
    expect(c.host).toBe('127.0.0.1');
    expect(c.port).toBe(8787);
    const d = loadConfig({ ...base, ZEITLINIE_DB: 'x/y.db', ZEITLINIE_PUBLIC: '/abs/pub' }, '/work');
    expect(d.dbPath).toBe('/work/x/y.db');
    expect(d.publicDir).toBe('/abs/pub');
  });

  it('prüft PORT', () => {
    expect(loadConfig({ ...base, PORT: '9000' }, '/x').port).toBe(9000);
    for (const p of ['0', '65536', 'abc', '1.5']) {
      expect(() => loadConfig({ ...base, PORT: p }, '/x')).toThrow(/PORT/);
    }
  });
});
