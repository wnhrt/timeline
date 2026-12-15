import type Database from 'better-sqlite3';
import { createHash, timingSafeEqual } from 'node:crypto';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import * as oidc from 'openid-client';
import type { AdminConfig, Allowed } from './config';
import { createSessionStore, SESSION_TTL_MS, type Session, type SessionStore } from './sessions';

export const SESSION_COOKIE = 'zl_session';
/** Bindet den Login-Zustand an den Browser, der den Login gestartet hat (Schutz vor Login-CSRF). */
const LOGIN_COOKIE = 'zl_login';
const LOGIN_COOKIE_PATH = '/admin/auth';
const LOGIN_STATE_TTL_MS = 10 * 60 * 1000;
const SCOPE = 'openid email profile';
const DEFAULT_RETURN = '/admin/';

export type AuthEnv = { Variables: { session: Session } };

const MSG_INVALID = 'Anmeldung abgelaufen oder ungültig – bitte erneut anmelden.';
const MSG_UNREACHABLE = 'Anmeldedienst nicht erreichbar – bitte später erneut versuchen.';

function page(title: string, message: string): string {
  return `<!doctype html>
<html lang="de">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body><h1>${title}</h1><p>${message}</p><p><a href="/">Zur Zeitlinie</a></p></body>
</html>`;
}

function isApi(c: Context): boolean {
  return c.req.path === '/admin/api' || c.req.path.startsWith('/admin/api/');
}

/** Kurzbeschreibung eines Fehlers fürs Log: nie Tokens, Codes oder Secrets. */
function describeError(err: unknown): string {
  if (!(err instanceof Error)) return 'unbekannter Fehler';
  const e = err as Error & { code?: unknown; error?: unknown };
  const parts = [e.name];
  if (typeof e.code === 'string') parts.push(e.code);
  if (typeof e.error === 'string') parts.push(e.error);
  parts.push(e.message);
  return parts.join(': ');
}

/** Vergleich in konstanter Zeit, über die Hashes (gleich lang, unabhängig von der Eingabe). */
function sameValue(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Rücksprungziel nach dem Login: nur Pfade unter /admin/, sonst /admin/. */
function safeReturn(raw: string | undefined): string {
  if (raw && raw.length <= 2000 && raw.startsWith('/admin/') && !/[\\\u0000-\u001f\u007f]/.test(raw)) {
    return raw;
  }
  return DEFAULT_RETURN;
}

export function isAllowed(
  allowed: Allowed[],
  claims: { sub: string; email?: string; email_verified?: boolean },
): boolean {
  const email = claims.email_verified === true && typeof claims.email === 'string'
    ? claims.email.trim().toLowerCase()
    : undefined;
  return allowed.some((a) => ('sub' in a ? a.sub === claims.sub : email !== undefined && a.email === email));
}

/** CSRF-Schutz: Anfragen außer GET/HEAD brauchen einen Origin-Header gleich dem Verwaltungs-Origin. */
export function requireSameOrigin(origin: string): MiddlewareHandler {
  return async (c, next) => {
    const method = c.req.method;
    if (method === 'GET' || method === 'HEAD' || c.req.header('origin') === origin) {
      await next();
      return;
    }
    if (isApi(c)) return c.json({ error: 'forbidden' }, 403);
    return c.html(page('Anfrage abgelehnt', 'Die Anfrage kam nicht von der Verwaltungsseite.'), 403);
  };
}

/** Lässt nur Anfragen mit gültiger Sitzung durch und legt sie unter `session` ab. */
export function requireSession(store: SessionStore, allowed: Allowed[]): MiddlewareHandler<AuthEnv> {
  return async (c, next) => {
    const value = getCookie(c, SESSION_COOKIE);
    let session = value ? store.get(value) : undefined;
    // Die Freigabeliste gilt bei jeder Anfrage: wer nicht mehr darauf steht, verliert die Sitzung.
    if (value && session && !isAllowed(allowed, {
      sub: session.sub,
      ...(session.email !== undefined ? { email: session.email } : {}),
      email_verified: session.emailVerified,
    })) {
      store.delete(value);
      session = undefined;
    }
    if (!session) {
      if (isApi(c)) return c.json({ error: 'unauthorized' }, 401);
      const target = c.req.path + new URL(c.req.url).search;
      return c.redirect(`/admin/login?return=${encodeURIComponent(target)}`, 302);
    }
    c.set('session', session);
    await next();
  };
}

interface LoginStateRow {
  code_verifier: string;
  nonce: string;
  return_to: string;
  expires_at: string;
}

/** Login, Callback und Abmelden über OpenID Connect (Authorization Code Flow mit PKCE). */
export async function authRoutes(
  cfg: AdminConfig,
  db: Database.Database,
  opts: { now?: () => number } = {},
): Promise<Hono> {
  const now = opts.now ?? Date.now;
  const iso = (ms: number) => new Date(ms).toISOString();
  const store = createSessionStore(db, now);

  // Discovery erst bei Bedarf und dann zwischengespeichert; ein Fehlschlag wird nicht gemerkt.
  let discovered: Promise<oidc.Configuration> | undefined;
  const getConfig = (): Promise<oidc.Configuration> => {
    discovered ??= oidc
      .discovery(
        new URL(cfg.oidc.issuer),
        cfg.oidc.clientId,
        cfg.oidc.clientSecret,
        undefined,
        cfg.oidc.allowInsecureHttp ? { execute: [oidc.allowInsecureRequests] } : undefined,
      )
      .catch((err: unknown) => {
        discovered = undefined;
        throw err;
      });
    return discovered;
  };
  const unreachable = (c: Context, err: unknown) => {
    console.warn(`OIDC-Discovery fehlgeschlagen: ${describeError(err)}`);
    return c.html(page('Anmeldung nicht möglich', MSG_UNREACHABLE), 502);
  };
  const invalid = (c: Context) => c.html(page('Anmeldung fehlgeschlagen', MSG_INVALID), 400);

  const insertState = db.prepare(
    'INSERT INTO login_states (state, code_verifier, nonce, return_to, expires_at) VALUES (?, ?, ?, ?, ?)',
  );
  const purgeStates = db.prepare('DELETE FROM login_states WHERE expires_at <= ?');
  const takeState = db.prepare(
    'DELETE FROM login_states WHERE state = ? RETURNING code_verifier, nonce, return_to, expires_at',
  );

  const app = new Hono();

  app.get('/admin/login', async (c) => {
    let config: oidc.Configuration;
    try {
      config = await getConfig();
    } catch (err) {
      return unreachable(c, err);
    }
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);
    const t = now();
    purgeStates.run(iso(t));
    insertState.run(state, codeVerifier, nonce, safeReturn(c.req.query('return')), iso(t + LOGIN_STATE_TTL_MS));
    setCookie(c, LOGIN_COOKIE, state, {
      httpOnly: true,
      sameSite: 'Lax',
      path: LOGIN_COOKIE_PATH,
      secure: cfg.secureCookie,
      maxAge: LOGIN_STATE_TTL_MS / 1000,
    });
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: cfg.oidc.redirectUrl,
      scope: SCOPE,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      nonce,
    });
    return c.redirect(url.toString(), 302);
  });

  app.get('/admin/auth/callback', async (c) => {
    const state = c.req.query('state');
    // Nur der Browser, der den Login gestartet hat, darf ihn abschließen; sonst bleibt der Zustand unberührt.
    const bound = getCookie(c, LOGIN_COOKIE);
    if (!state || !bound || !sameValue(bound, state)) return invalid(c);
    deleteCookie(c, LOGIN_COOKIE, {
      httpOnly: true,
      sameSite: 'Lax',
      path: LOGIN_COOKIE_PATH,
      secure: cfg.secureCookie,
    });
    // Einmalig: der Zustand wird beim ersten Callback verbraucht, egal wie er ausgeht.
    const row = takeState.get(state) as LoginStateRow | undefined;
    if (!row || row.expires_at <= iso(now())) return invalid(c);

    let config: oidc.Configuration;
    try {
      config = await getConfig();
    } catch (err) {
      return unreachable(c, err);
    }

    // Die Redirect-URI für den Token-Austausch kommt aus der Konfiguration, nicht aus dem Host-Header.
    const currentUrl = new URL(cfg.oidc.redirectUrl);
    currentUrl.search = new URL(c.req.url).search;
    let idToken: string;
    let claims: oidc.IDToken;
    try {
      const tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
        pkceCodeVerifier: row.code_verifier,
        expectedState: state,
        expectedNonce: row.nonce,
        idTokenExpected: true,
      });
      const parsed = tokens.claims();
      if (!tokens.id_token || !parsed) throw new Error('Antwort ohne id_token');
      idToken = tokens.id_token;
      claims = parsed;
    } catch (err) {
      console.warn(`Anmeldung fehlgeschlagen: ${describeError(err)}`);
      return invalid(c);
    }

    const email = typeof claims.email === 'string' ? claims.email : undefined;
    const emailVerified = typeof claims.email_verified === 'boolean' ? claims.email_verified : undefined;
    if (!isAllowed(cfg.allowed, { sub: claims.sub, email, email_verified: emailVerified })) {
      return c.html(
        page('Kein Zugriff', 'Kein Zugriff: Dieses Konto ist für die Verwaltung nicht freigegeben.'),
        403,
      );
    }

    const old = getCookie(c, SESSION_COOKIE);
    if (old) store.delete(old);
    store.purgeExpired();
    const value = store.create({
      sub: claims.sub,
      ...(email !== undefined ? { email } : {}),
      emailVerified: emailVerified === true,
      idToken,
    });
    setCookie(c, SESSION_COOKIE, value, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/admin',
      secure: cfg.secureCookie,
      maxAge: SESSION_TTL_MS / 1000,
    });
    return c.redirect(row.return_to, 302);
  });

  app.post('/admin/logout', requireSameOrigin(cfg.origin), async (c) => {
    const value = getCookie(c, SESSION_COOKIE);
    const session = value ? store.get(value) : undefined;
    if (value) store.delete(value);
    deleteCookie(c, SESSION_COOKIE, {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/admin',
      secure: cfg.secureCookie,
    });
    let target = '/';
    if (session) {
      try {
        const config = await getConfig();
        if (config.serverMetadata().end_session_endpoint) {
          target = oidc
            .buildEndSessionUrl(config, {
              id_token_hint: session.idToken,
              post_logout_redirect_uri: `${cfg.origin}/`,
            })
            .toString();
        }
      } catch (err) {
        console.warn(`OIDC-Discovery fehlgeschlagen: ${describeError(err)}`);
      }
    }
    return c.redirect(target, 303);
  });

  return app;
}
