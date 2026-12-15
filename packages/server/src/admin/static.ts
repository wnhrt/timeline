import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
};

/** Zerlegt einen Anfragepfad sicher in Segmente; undefined, wenn er verdächtig ist. */
export function safeSegments(rawPath: string): string[] | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return undefined;
  }
  if (/[\u0000-\u001f\u007f\\]/.test(decoded)) return undefined;
  const parts = decoded.split('/').filter((s) => s !== '');
  if (parts.some((s) => s === '.' || s === '..')) return undefined;
  return parts;
}

export interface FileOptions {
  headers?: (relPath: string) => Record<string, string>;
}

/**
 * Liefert eine Datei unterhalb von `root`. Alles außerhalb (auch über Symlinks), Punktdateien
 * und alles Fehlende ergeben 404; ein Verzeichnis liefert seine index.html.
 */
export async function serveFile(
  root: string,
  segments: string[] | undefined,
  opts: FileOptions = {},
): Promise<Response> {
  const notFound = () =>
    new Response('Nicht gefunden', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  if (!segments || segments.some((s) => s.startsWith('.'))) return notFound();
  try {
    const base = await realpath(resolve(root));
    let file = resolve(join(base, ...segments));
    if (file !== base && !file.startsWith(base + sep)) return notFound();
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    file = await realpath(file);
    if (!file.startsWith(base + sep)) return notFound();
    if (!(await stat(file)).isFile()) return notFound();
    const body = await readFile(file);
    return new Response(new Uint8Array(body), {
      headers: {
        'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
        'x-content-type-options': 'nosniff',
        ...(opts.headers?.(segments.join('/')) ?? {}),
      },
    });
  } catch {
    return notFound();
  }
}

const HASHED = /\.[0-9a-f]{10}\.json$/;

/** Cache-Regeln für /data: Manifest nie zwischenspeichern, Dateien mit Hash unbegrenzt. */
export function dataHeaders(rel: string): Record<string, string> {
  if (rel === 'manifest.json') return { 'cache-control': 'no-store' };
  if (HASHED.test(rel)) return { 'cache-control': 'public, max-age=31536000, immutable' };
  return { 'cache-control': 'no-cache' };
}
