export interface ViewState {
  center: number;
  span: number;
  hidden: string[];
}

/** Kürzeste Darstellung, die beim Einlesen exakt dieselbe Zahl ergibt (auch tiefe Zeit auf Tagesebene). */
function num(n: number): string {
  return String(n);
}

export function encodeState(s: ViewState): string {
  let out = `#t=${num(s.center)}&s=${num(s.span)}`;
  if (s.hidden.length > 0) out += `&x=${s.hidden.map(encodeURIComponent).join(',')}`;
  return out;
}

function finite(v: string): number | undefined {
  if (v.trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function decodeId(v: string): string | undefined {
  if (v === '') return undefined;
  try {
    return decodeURIComponent(v);
  } catch {
    return undefined;
  }
}

/** Unbekannte Schlüssel und nicht endliche Zahlen werden ignoriert. */
export function decodeState(hash: string): Partial<ViewState> {
  const out: Partial<ViewState> = {};
  for (const part of hash.replace(/^#/, '').split('&')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const key = part.slice(0, eq);
    const value = part.slice(eq + 1);
    if (key === 't') {
      const n = finite(value);
      if (n !== undefined) out.center = n;
    } else if (key === 's') {
      const n = finite(value);
      if (n !== undefined) out.span = n;
    } else if (key === 'x') {
      const ids = value.split(',').map(decodeId).filter((id): id is string => id !== undefined);
      if (ids.length > 0) out.hidden = ids;
    }
  }
  // Vollständiger Zustand (t und s vorhanden) ohne x: nichts ausgeblendet, damit decode(encode(s)) = s gilt.
  if (out.center !== undefined && out.span !== undefined && out.hidden === undefined) out.hidden = [];
  return out;
}
