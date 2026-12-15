import { isAbsolute, resolve } from 'node:path';

export type Allowed = { email: string } | { sub: string };

export interface AdminConfig {
  dbPath: string;
  publicDir: string;
  viewerDist: string;
  host: string;
  port: number;
  /** Origin (Schema, Host, Port) der Verwaltung, abgeleitet aus OIDC_REDIRECT_URL. */
  origin: string;
  oidc: {
    issuer: string;
    clientId: string;
    clientSecret: string;
    redirectUrl: string;
    /** Nur Tests und Entwicklungsstart setzen das per Code, nie aus der Umgebung. */
    allowInsecureHttp: boolean;
  };
  allowed: Allowed[];
  secureCookie: boolean;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

const CALLBACK_PATH = '/admin/auth/callback';

/** Liest die Konfiguration des Verwaltungsservers; nennt bei Fehlern alle Probleme auf einmal. */
export function loadConfig(env: Record<string, string | undefined>, cwd: string): AdminConfig {
  const problems: string[] = [];
  const get = (name: string): string => {
    const v = env[name]?.trim();
    if (!v) problems.push(`${name} fehlt`);
    return v ?? '';
  };
  const path = (name: string, fallback: string): string => {
    const v = env[name]?.trim() || fallback;
    return isAbsolute(v) ? v : resolve(cwd, v);
  };

  const issuer = get('OIDC_ISSUER');
  const clientId = get('OIDC_CLIENT_ID');
  const clientSecret = get('OIDC_CLIENT_SECRET');
  const redirectUrl = get('OIDC_REDIRECT_URL');
  const allowedRaw = get('ADMIN_ALLOWED');

  if (issuer) {
    let ok = false;
    try {
      ok = new URL(issuer).protocol === 'https:';
    } catch {
      // keine URL
    }
    if (!ok) problems.push('OIDC_ISSUER muss eine gültige https-URL sein (https ist Pflicht)');
  }

  let origin = '';
  let secureCookie = false;
  if (redirectUrl) {
    try {
      const u = new URL(redirectUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Schema');
      if (u.pathname !== CALLBACK_PATH) {
        problems.push(`OIDC_REDIRECT_URL muss auf ${CALLBACK_PATH} enden`);
      }
      origin = u.origin;
      secureCookie = u.protocol === 'https:';
    } catch {
      problems.push('OIDC_REDIRECT_URL ist keine gültige http(s)-URL');
    }
  }

  const allowed: Allowed[] = [];
  for (const part of allowedRaw.split(',')) {
    const t = part.trim();
    if (!t) continue;
    if (t.startsWith('sub:')) {
      const sub = t.slice(4).trim();
      if (sub) allowed.push({ sub });
    } else {
      allowed.push({ email: t.toLowerCase() });
    }
  }
  if (allowedRaw && allowed.length === 0) problems.push('ADMIN_ALLOWED enthält keinen Eintrag');

  let port = 8787;
  if (env.PORT !== undefined && env.PORT.trim() !== '') {
    const p = env.PORT.trim();
    port = /^\d+$/.test(p) ? Number(p) : NaN;
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      problems.push('PORT muss eine ganze Zahl von 1 bis 65535 sein');
    }
  }

  if (problems.length > 0) {
    throw new ConfigError(`Ungültige Konfiguration: ${problems.join('; ')}`);
  }

  return {
    dbPath: path('ZEITLINIE_DB', 'out/db/zeitlinie.db'),
    publicDir: path('ZEITLINIE_PUBLIC', 'out/public'),
    viewerDist: path('ZEITLINIE_VIEWER_DIST', 'packages/viewer/dist'),
    host: env.HOST?.trim() || '127.0.0.1',
    port,
    origin,
    oidc: { issuer, clientId, clientSecret, redirectUrl, allowInsecureHttp: false },
    allowed,
    secureCookie,
  };
}
