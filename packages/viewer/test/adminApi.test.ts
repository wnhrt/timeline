import { describe, expect, it } from 'vitest';
import { SESSION_EXPIRED_MESSAGE, onUnauthorized } from '../src/admin/api';

describe('onUnauthorized', () => {
  it('leitet bei lesenden Anfragen zum Login um', () => {
    expect(onUnauthorized('GET')).toBe('redirect');
    expect(onUnauthorized('get')).toBe('redirect');
    expect(onUnauthorized('HEAD')).toBe('redirect');
  });

  it('meldet bei schreibenden Anfragen nur einen Fehler, damit Eingaben erhalten bleiben', () => {
    for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) expect(onUnauthorized(m)).toBe('error');
  });

  it('nennt den Weg zurück in der Meldung', () => {
    expect(SESSION_EXPIRED_MESSAGE).toBe(
      'Sitzung abgelaufen – bitte in einem neuen Tab anmelden und dann erneut speichern.',
    );
  });
});
