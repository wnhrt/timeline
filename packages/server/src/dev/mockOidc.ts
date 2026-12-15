/**
 * Nachgebildeter OpenID-Connect-Anbieter für Tests und lokale Entwicklung.
 * Nur Entwicklungswerkzeug: darf von keinem Produktionspfad importiert werden
 * (jose ist nur Entwicklungsabhängigkeit).
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

export interface MockUser {
  sub: string;
  email?: string;
  email_verified?: boolean;
}

export interface MockOidc {
  issuer: string;
  close(): Promise<void>;
  /** Jeder Aufruf von /end_session, in Reihenfolge. */
  endSessionCalls: URL[];
}

interface PendingCode {
  redirectUri: string;
  codeChallenge: string;
  nonce?: string;
  user: MockUser;
}

const KID = 'mock-1';

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function text(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(body);
}

function redirect(res: ServerResponse, location: string): void {
  res.writeHead(302, { location });
  res.end();
}

/** Startet den Anbieter auf 127.0.0.1 mit freiem Port. `/authorize` genehmigt sofort mit `user()`. */
export async function startMockOidc(opts: {
  clientId: string;
  clientSecret: string;
  user: () => MockUser;
}): Promise<MockOidc> {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const publicJwk = { ...(await exportJWK(publicKey)), kid: KID, alg: 'RS256', use: 'sig' };
  const codes = new Map<string, PendingCode>();
  const endSessionCalls: URL[] = [];
  let issuer = '';

  async function token(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const form = new URLSearchParams(await readBody(req));
    let clientId = form.get('client_id') ?? '';
    let clientSecret = form.get('client_secret') ?? '';
    const basic = /^Basic (.+)$/i.exec(req.headers.authorization ?? '');
    if (basic) {
      const decoded = Buffer.from(basic[1]!, 'base64').toString('utf8');
      const i = decoded.indexOf(':');
      clientId = decodeURIComponent(decoded.slice(0, i));
      clientSecret = decodeURIComponent(decoded.slice(i + 1));
    }
    if (!sameSecret(clientId, opts.clientId) || !sameSecret(clientSecret, opts.clientSecret)) {
      return json(res, 401, { error: 'invalid_client' });
    }
    if (form.get('grant_type') !== 'authorization_code') {
      return json(res, 400, { error: 'unsupported_grant_type' });
    }
    const code = form.get('code') ?? '';
    const pending = codes.get(code);
    codes.delete(code);
    const verifier = form.get('code_verifier') ?? '';
    if (
      !pending ||
      pending.redirectUri !== form.get('redirect_uri') ||
      createHash('sha256').update(verifier).digest('base64url') !== pending.codeChallenge
    ) {
      return json(res, 400, { error: 'invalid_grant' });
    }
    const { user } = pending;
    const claims: Record<string, unknown> = { sub: user.sub };
    if (pending.nonce !== undefined) claims.nonce = pending.nonce;
    if (user.email !== undefined) claims.email = user.email;
    if (user.email_verified !== undefined) claims.email_verified = user.email_verified;
    const idToken = await new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: KID })
      .setIssuer(issuer)
      .setAudience(opts.clientId)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);
    json(res, 200, {
      access_token: randomBytes(32).toString('base64url'),
      token_type: 'Bearer',
      expires_in: 300,
      id_token: idToken,
    });
  }

  function authorize(url: URL, res: ServerResponse): void {
    const p = url.searchParams;
    const redirectUri = p.get('redirect_uri');
    const codeChallenge = p.get('code_challenge');
    if (
      p.get('client_id') !== opts.clientId ||
      p.get('response_type') !== 'code' ||
      !redirectUri ||
      p.get('code_challenge_method') !== 'S256' ||
      !codeChallenge ||
      !(p.get('scope') ?? '').split(' ').includes('openid')
    ) {
      return text(res, 400, 'Ungültige Autorisierungsanfrage');
    }
    const code = randomBytes(24).toString('base64url');
    const nonce = p.get('nonce');
    codes.set(code, {
      redirectUri,
      codeChallenge,
      ...(nonce !== null ? { nonce } : {}),
      user: { ...opts.user() },
    });
    const back = new URL(redirectUri);
    back.searchParams.set('code', code);
    const state = p.get('state');
    if (state !== null) back.searchParams.set('state', state);
    redirect(res, back.toString());
  }

  function endSession(url: URL, res: ServerResponse): void {
    endSessionCalls.push(url);
    const back = url.searchParams.get('post_logout_redirect_uri');
    if (back) return redirect(res, back);
    text(res, 200, 'Abgemeldet');
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', issuer);
    const route = `${req.method} ${url.pathname}`;
    const handle = async (): Promise<void> => {
      switch (route) {
        case 'GET /.well-known/openid-configuration':
          return json(res, 200, {
            issuer,
            authorization_endpoint: `${issuer}/authorize`,
            token_endpoint: `${issuer}/token`,
            jwks_uri: `${issuer}/jwks`,
            end_session_endpoint: `${issuer}/end_session`,
            response_types_supported: ['code'],
            grant_types_supported: ['authorization_code'],
            subject_types_supported: ['public'],
            id_token_signing_alg_values_supported: ['RS256'],
            code_challenge_methods_supported: ['S256'],
            token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
            scopes_supported: ['openid', 'email', 'profile'],
          });
        case 'GET /authorize':
          return authorize(url, res);
        case 'POST /token':
          return token(req, res);
        case 'GET /jwks':
          return json(res, 200, { keys: [publicJwk] });
        case 'GET /end_session':
          return endSession(url, res);
        default:
          return text(res, 404, 'Nicht gefunden');
      }
    };
    handle().catch(() => {
      if (!res.headersSent) text(res, 500, 'Fehler im nachgebildeten Anbieter');
      else res.end();
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    issuer,
    endSessionCalls,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
