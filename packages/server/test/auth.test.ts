import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import type { AdminConfig } from '../src/admin/config';
import {
  authRoutes,
  isAllowed,
  requireSameOrigin,
  requireSession,
  type AuthEnv,
} from '../src/admin/auth';
import { createSessionStore } from '../src/admin/sessions';
import { openDb } from '../src/db/open';
import { startMockOidc } from '../src/dev/mockOidc';

const ORIGIN = 'http://localhost:8787';
const CLIENT_ID = 'zeitlinie-test';
const CLIENT_SECRET = 'test-geheimnis';
const H = 3600 * 1000;

type User = { sub: string; email?: string; email_verified?: boolean };
let user: User = { sub: 's1', email: 'Kurator@Example.org', email_verified: true };
let mock: Awaited<ReturnType<typeof startMockOidc>>;

beforeAll(async () => {
  mock = await startMockOidc({ clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, user: () => user });
});
afterAll(async () => {
  await mock.close();
});

function config(over: Partial<AdminConfig> = {}, issuer = mock.issuer): AdminConfig {
  return {
    dbPath: ':memory:',
    publicDir: '/nirgends/public',
    viewerDist: '/nirgends/dist',
    host: '127.0.0.1',
    port: 8787,
    origin: ORIGIN,
    oidc: {
      issuer,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      redirectUrl: `${ORIGIN}/admin/auth/callback`,
      allowInsecureHttp: true,
    },
    allowed: [{ email: 'kurator@example.org' }],
    secureCookie: false,
    ...over,
  };
}

async function setup(over: Partial<AdminConfig> = {}, issuer?: string) {
  const db = openDb(':memory:');
  let t = Date.now();
  const now = () => t;
  const cfg = config(over, issuer);
  const auth = await authRoutes(cfg, db, { now });
  const store = createSessionStore(db, now);
  // Wie später in createApp: Auth-Routen plus geschützter Bereich.
  const app = new Hono<AuthEnv>();
  app.route('/', auth);
  app.use('/admin/*', requireSession(store, cfg.allowed));
  app.get('/admin/api/ich', (c) => c.json({ sub: c.get('session').sub }));
  app.get('/admin/*', (c) => c.text(`geschützt für ${c.get('session').sub}`));
  return { db, app, store, cfg, advance: (ms: number) => { t += ms; } };
}

interface Started { url: URL; loginCookie: string; setCookie: string }
interface Authorized { cb: URL; loginCookie: string }

/** GET /admin/login → URL beim Anbieter, dazu das Cookie, das den Login-Zustand an den Browser bindet. */
async function startLogin(app: Hono<AuthEnv>, ret?: string): Promise<Started> {
  const q = ret === undefined ? '' : `?return=${encodeURIComponent(ret)}`;
  const res = await app.request(`/admin/login${q}`);
  expect(res.status).toBe(302);
  const setCookie = res.headers.get('set-cookie') ?? '';
  const loginCookie = /(?:^|,\s*)zl_login=([^;]*)/.exec(setCookie)?.[1];
  expect(loginCookie).toBeTruthy();
  return { url: new URL(res.headers.get('location')!), loginCookie: loginCookie!, setCookie };
}

/** Anbieter genehmigt sofort → Callback-URL beim Server. */
async function authorize(start: Started): Promise<Authorized> {
  const res = await fetch(start.url, { redirect: 'manual' });
  expect(res.status).toBe(302);
  return { cb: new URL(res.headers.get('location')!), loginCookie: start.loginCookie };
}

/** Callback wie ein Browser, der das zl_login-Cookie mitschickt (null = ohne Cookie). */
function callback(app: Hono<AuthEnv>, a: Authorized, loginCookie: string | null = a.loginCookie) {
  const init: RequestInit = loginCookie === null ? {} : { headers: { cookie: `zl_login=${loginCookie}` } };
  return app.request(a.cb.pathname + a.cb.search, init);
}

async function login(app: Hono<AuthEnv>, ret?: string) {
  const a = await authorize(await startLogin(app, ret));
  const res = await callback(app, a);
  return { res, a, cookie: sessionCookie(res) };
}

function sessionCookie(res: Response): string | undefined {
  return /(?:^|,\s*)zl_session=([^;]*)/.exec(res.headers.get('set-cookie') ?? '')?.[1];
}

function withCookie(value: string, init: RequestInit = {}): RequestInit {
  return { ...init, headers: { ...(init.headers as Record<string, string>), cookie: `zl_session=${value}` } };
}

describe('GET /admin/login', () => {
  it('leitet mit PKCE (S256), state, nonce und Scope zum Anbieter weiter', async () => {
    const { app } = await setup();
    const { url: u } = await startLogin(app, '/admin/x');
    expect(u.origin + u.pathname).toBe(`${mock.issuer}/authorize`);
    const p = u.searchParams;
    expect(p.get('response_type')).toBe('code');
    expect(p.get('client_id')).toBe(CLIENT_ID);
    expect(p.get('redirect_uri')).toBe(`${ORIGIN}/admin/auth/callback`);
    expect(p.get('scope')).toBe('openid email profile');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.get('state')).toBeTruthy();
    expect(p.get('nonce')).toBeTruthy();
    expect(u.toString()).not.toContain(CLIENT_SECRET);
  });

  it('meldet 502, wenn der Anbieter nicht erreichbar ist; die App entsteht trotzdem', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { app } = await setup({}, 'http://127.0.0.1:1');
    const res = await app.request('/admin/login');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain(CLIENT_SECRET);
    warn.mockRestore();
    expect(res.status).toBe(502);
    expect(res.headers.get('content-type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('Anmeldedienst nicht erreichbar');
  });
});

describe('GET /admin/auth/callback', () => {
  it('meldet einen zugelassenen Nutzer an und setzt das Sitzungs-Cookie', async () => {
    user = { sub: 's1', email: 'Kurator@Example.org', email_verified: true };
    const { app, db } = await setup();
    const { res, cookie } = await login(app, '/admin/x');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/admin/x');
    const sc = res.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sc).toContain('HttpOnly');
    expect(sc).toContain('SameSite=Lax');
    expect(sc).toContain('Path=/admin');
    expect(sc).toContain('Max-Age=43200');
    expect(sc).not.toContain('Secure');
    const row = db.prepare('SELECT sub, email, id_token FROM sessions').get() as { sub: string; email: string; id_token: string };
    expect(row.sub).toBe('s1');
    expect(row.email).toBe('Kurator@Example.org');
    expect(row.id_token.split('.')).toHaveLength(3);
    expect(db.prepare('SELECT COUNT(*) AS n FROM login_states').get()).toEqual({ n: 0 });

    const page = await app.request('/admin/x', withCookie(cookie!));
    expect(page.status).toBe(200);
    expect(await page.text()).toBe('geschützt für s1');
  });

  it('setzt Secure, wenn die Verwaltung über https läuft', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app } = await setup({ secureCookie: true });
    const { res } = await login(app);
    expect(res.headers.get('set-cookie')).toContain('Secure');
  });

  it('lässt eine nicht bestätigte E-Mail-Adresse nicht zu', async () => {
    user = { sub: 's1', email: 'Kurator@Example.org', email_verified: false };
    const { app, db } = await setup();
    const { res } = await login(app, '/admin/x');
    expect(res.status).toBe(403);
    expect(sessionCookie(res)).toBeUndefined();
    const html = await res.text();
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('Kein Zugriff');
    expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 });
  });

  it('lässt einen nicht eingetragenen Nutzer nicht zu, einen per sub eingetragenen schon', async () => {
    user = { sub: 'fremd', email: 'jemand@example.org', email_verified: true };
    const a = await setup();
    expect((await login(a.app)).res.status).toBe(403);

    user = { sub: 'fremd', email: 'jemand@example.org', email_verified: false };
    const b = await setup({ allowed: [{ sub: 'fremd' }] });
    const { res, cookie } = await login(b.app);
    expect(res.status).toBe(302);
    expect(cookie).toBeDefined();
  });

  it('nimmt denselben state nur einmal an', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app } = await setup();
    const { res, a } = await login(app);
    expect(res.status).toBe(302);
    const warn = vi.spyOn(console, 'warn');
    const again = await callback(app, a);
    // Abgewiesen, bevor der Anbieter gefragt wird: kein Fehler im Log.
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    expect(again.status).toBe(400);
    expect(sessionCookie(again)).toBeUndefined();
    expect(await again.text()).toContain('Anmeldung abgelaufen oder ungültig – bitte erneut anmelden');
  });

  it('lehnt unbekannten oder fehlenden state ab', async () => {
    const { app } = await setup();
    for (const q of ['?code=abc&state=unbekannt', '?code=abc', '']) {
      const res = await app.request(`/admin/auth/callback${q}`);
      expect(res.status).toBe(400);
      expect(await res.text()).toContain('Anmeldung abgelaufen oder ungültig – bitte erneut anmelden');
    }
  });

  it('lehnt einen Login-Zustand ab, der älter als 10 Minuten ist', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app, advance } = await setup();
    const a = await authorize(await startLogin(app));
    advance(10 * 60 * 1000 + 1000);
    const res = await callback(app, a);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Anmeldung abgelaufen oder ungültig');
  });

  it('lehnt einen verfälschten Code ab, ohne Code oder Token zu protokollieren', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { app, db } = await setup();
      const a = await authorize(await startLogin(app));
      const code = a.cb.searchParams.get('code')!;
      a.cb.searchParams.set('code', 'verfaelscht');
      const res = await callback(app, a);
      expect(res.status).toBe(400);
      expect(await res.text()).toContain('Anmeldung abgelaufen oder ungültig');
      expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 });
      expect(warn).toHaveBeenCalledTimes(1);
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).not.toContain(code);
      expect(logged).not.toContain('verfaelscht');
      expect(logged).not.toContain(CLIENT_SECRET);
    } finally {
      warn.mockRestore();
    }
  });

  it('setzt beim Login ein kurzlebiges Cookie, das den state an den Browser bindet', async () => {
    const { app } = await setup({ secureCookie: true });
    const { url, loginCookie, setCookie } = await startLogin(app);
    expect(loginCookie).toBe(url.searchParams.get('state'));
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/admin/auth');
    expect(setCookie).toContain('Max-Age=600');
    expect(setCookie).toContain('Secure');
  });

  it('lehnt einen Callback ohne zl_login-Cookie ab und verbraucht den Zustand nicht', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app, db } = await setup();
    const warn = vi.spyOn(console, 'warn');
    // Angreifer startet den Login, gibt die Callback-URL an das Opfer weiter.
    const a = await authorize(await startLogin(app));
    const res = await callback(app, a, null);
    expect(res.status).toBe(400);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await res.text()).toContain('Anmeldung abgelaufen oder ungültig – bitte erneut anmelden');
    expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT COUNT(*) AS n FROM login_states').get()).toEqual({ n: 1 });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('lehnt einen Callback ab, dessen zl_login-Cookie einen anderen gültigen state nennt', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app, db } = await setup();
    const victim = await startLogin(app);
    const attacker = await authorize(await startLogin(app));
    const res = await callback(app, attacker, victim.loginCookie);
    expect(res.status).toBe(400);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await res.text()).toContain('Anmeldung abgelaufen oder ungültig – bitte erneut anmelden');
    expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 });
    const states = (db.prepare('SELECT state FROM login_states').all() as { state: string }[]).map((r) => r.state);
    expect(states).toContain(victim.loginCookie);
    expect(states).toContain(attacker.cb.searchParams.get('state'));

    // Der Login des Opfers funktioniert danach weiterhin.
    const own = await callback(app, await authorize(victim));
    expect(own.status).toBe(302);
    expect(sessionCookie(own)).toBeDefined();
  });

  it('löscht das zl_login-Cookie nach dem Callback', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app } = await setup();
    const { res } = await login(app);
    const sc = res.headers.get('set-cookie')!;
    expect(sc).toMatch(/zl_login=;/);
    expect(sc).toMatch(/zl_login=; Max-Age=0; Path=\/admin\/auth/);
  });

  it('springt nie auf fremde Ziele zurück', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app } = await setup();
    for (const ret of ['https://fremd.example', '//fremd', '/anderswo', '/admin', '/admin/\\\\fremd', undefined]) {
      const { res } = await login(app, ret);
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('/admin/');
    }
    const { res } = await login(app, '/admin/kategorien?x=1');
    expect(res.headers.get('location')).toBe('/admin/kategorien?x=1');
  });
});

describe('POST /admin/logout', () => {
  it('löscht die Sitzung und leitet zum end_session_endpoint weiter', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app, db } = await setup();
    const { cookie } = await login(app);
    const idToken = (db.prepare('SELECT id_token FROM sessions').get() as { id_token: string }).id_token;

    const res = await app.request('/admin/logout', withCookie(cookie!, { method: 'POST', headers: { origin: ORIGIN } }));
    expect(res.status).toBe(303);
    const loc = new URL(res.headers.get('location')!);
    expect(loc.origin + loc.pathname).toBe(`${mock.issuer}/end_session`);
    expect(loc.searchParams.get('id_token_hint')).toBe(idToken);
    expect(loc.searchParams.get('post_logout_redirect_uri')).toBe(`${ORIGIN}/`);
    const sc = res.headers.get('set-cookie')!;
    expect(sc).toMatch(/zl_session=;/);
    expect(sc).toContain('Max-Age=0');
    expect(sc).toContain('Path=/admin');
    expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 });

    const before = mock.endSessionCalls.length;
    const end = await fetch(loc, { redirect: 'manual' });
    await end.body?.cancel();
    expect(mock.endSessionCalls.length).toBe(before + 1);

    const page = await app.request('/admin/x', withCookie(cookie!));
    expect(page.status).toBe(302);
  });

  it('leitet ohne Sitzung nach / weiter', async () => {
    const { app } = await setup();
    const res = await app.request('/admin/logout', { method: 'POST', headers: { origin: ORIGIN } });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/');
  });

  it('verlangt den passenden Origin', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app, db } = await setup();
    const { cookie } = await login(app);
    for (const headers of [{}, { origin: 'http://fremd.example' }, { origin: 'null' }] as Record<string, string>[]) {
      const res = await app.request('/admin/logout', withCookie(cookie!, { method: 'POST', headers }));
      expect(res.status).toBe(403);
    }
    expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 1 });
  });
});

describe('requireSession', () => {
  it('antwortet unter /admin/api ohne Sitzung mit 401 JSON', async () => {
    const { app } = await setup();
    const res = await app.request('/admin/api/ich');
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'unauthorized' });
  });

  it('leitet sonst zum Login mit Rücksprungziel weiter', async () => {
    const { app } = await setup();
    const res = await app.request('/admin/eintrag?id=5');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(`/admin/login?return=${encodeURIComponent('/admin/eintrag?id=5')}`);
  });

  it('lässt verfälschte und abgelaufene Cookies nicht durch', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app, advance } = await setup();
    const { cookie } = await login(app);
    const ok = await app.request('/admin/api/ich', withCookie(cookie!));
    expect(await ok.json()).toEqual({ sub: 's1' });
    const flipped = (cookie![0] === 'A' ? 'B' : 'A') + cookie!.slice(1);
    expect((await app.request('/admin/api/ich', withCookie(flipped))).status).toBe(401);
    expect((await app.request('/admin/api/ich', withCookie('kaputt;;'))).status).toBe(401);
    advance(12 * H + 1000);
    expect((await app.request('/admin/api/ich', withCookie(cookie!))).status).toBe(401);
  });
});

describe('requireSession prüft die Freigabeliste bei jeder Anfrage', () => {
  const guarded = (db: ReturnType<typeof openDb>, allowed: AdminConfig['allowed']) => {
    const app = new Hono<AuthEnv>();
    app.use('/admin/*', requireSession(createSessionStore(db), allowed));
    app.get('/admin/api/ich', (c) => c.json({ sub: c.get('session').sub }));
    return app;
  };
  const rows = (db: ReturnType<typeof openDb>) =>
    (db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n;

  it('entzieht einer entfernten E-Mail den Zugriff und löscht die Sitzung', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app, db } = await setup();
    const { cookie } = await login(app);
    expect((await app.request('/admin/api/ich', withCookie(cookie!))).status).toBe(200);
    const restarted = guarded(db, [{ email: 'andere@example.org' }]);
    const res = await restarted.request('/admin/api/ich', withCookie(cookie!));
    expect(res.status).toBe(401);
    expect(rows(db)).toBe(0);
  });

  it('lässt die Sitzung bei unveränderter Liste durch', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app, db } = await setup();
    const { cookie } = await login(app);
    const again = guarded(db, [{ email: 'kurator@example.org' }]);
    expect((await again.request('/admin/api/ich', withCookie(cookie!))).status).toBe(200);
    expect(rows(db)).toBe(1);
  });

  it('der sub-Eintrag gilt weiter, auch ohne verifizierte E-Mail', async () => {
    user = { sub: 'abc', email: 'x@example.org', email_verified: false };
    const { app, db } = await setup({ allowed: [{ sub: 'abc' }] });
    const { cookie } = await login(app);
    const again = guarded(db, [{ sub: 'abc' }]);
    expect((await again.request('/admin/api/ich', withCookie(cookie!))).status).toBe(200);
    const removed = guarded(db, [{ sub: 'zzz' }]);
    expect((await removed.request('/admin/api/ich', withCookie(cookie!))).status).toBe(401);
    expect(rows(db)).toBe(0);
  });

  it('Seitenanfragen werden nach dem Entzug zum Login geleitet', async () => {
    user = { sub: 's1', email: 'kurator@example.org', email_verified: true };
    const { app, db } = await setup();
    const { cookie } = await login(app);
    const res = await guarded(db, []).request('/admin/seite', withCookie(cookie!));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/admin/login');
  });
});

describe('requireSameOrigin', () => {
  const app = new Hono();
  app.use('*', requireSameOrigin(ORIGIN));
  app.all('*', (c) => c.text('ok'));

  it('lässt GET und HEAD ohne Origin durch', async () => {
    expect((await app.request('/admin/x')).status).toBe(200);
    expect((await app.request('/admin/x', { method: 'HEAD' })).status).toBe(200);
  });

  it('verlangt für andere Methoden den Verwaltungs-Origin', async () => {
    expect((await app.request('/admin/x', { method: 'POST', headers: { origin: ORIGIN } })).status).toBe(200);
    expect((await app.request('/admin/x', { method: 'DELETE' })).status).toBe(403);
    expect((await app.request('/admin/x', { method: 'PUT', headers: { origin: 'http://localhost:8788' } })).status).toBe(403);
    const api = await app.request('/admin/api/x', { method: 'POST' });
    expect(api.status).toBe(403);
    expect(await api.json()).toEqual({ error: 'forbidden' });
  });
});

describe('isAllowed', () => {
  const allowed = [{ email: 'kurator@example.org' }, { sub: 'abc' }];

  it('erkennt bestätigte E-Mail-Adressen ohne Rücksicht auf Groß- und Kleinschreibung', () => {
    expect(isAllowed(allowed, { sub: 'x', email: 'Kurator@Example.ORG', email_verified: true })).toBe(true);
    expect(isAllowed(allowed, { sub: 'x', email: 'kurator@example.org', email_verified: false })).toBe(false);
    expect(isAllowed(allowed, { sub: 'x', email: 'kurator@example.org' })).toBe(false);
    expect(isAllowed(allowed, { sub: 'x', email: 'andere@example.org', email_verified: true })).toBe(false);
  });

  it('erkennt sub genau', () => {
    expect(isAllowed(allowed, { sub: 'abc' })).toBe(true);
    expect(isAllowed(allowed, { sub: 'ABC' })).toBe(false);
    expect(isAllowed([], { sub: 'abc', email: 'kurator@example.org', email_verified: true })).toBe(false);
  });
});
