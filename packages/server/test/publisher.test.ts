import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Publisher } from '../src/admin/publisher';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('Publisher', () => {
  it('fasst mehrere Anfragen zu einem Lauf zusammen, 300 ms nach der letzten', () => {
    const run = vi.fn();
    const p = new Publisher(run);
    p.request();
    vi.advanceTimersByTime(100);
    p.request();
    vi.advanceTimersByTime(100);
    p.request();
    expect(p.status().pending).toBe(true);
    vi.advanceTimersByTime(299);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(p.status().pending).toBe(false);
    expect(p.status().lastRunAt).toBeDefined();
  });

  it('merkt Fehler und läuft beim nächsten request wieder', () => {
    const log = vi.fn();
    const run = vi.fn().mockImplementationOnce(() => { throw new Error('kaputt'); });
    const p = new Publisher(run, { log });
    p.request();
    vi.advanceTimersByTime(300);
    expect(p.status().lastError).toContain('kaputt');
    expect(log).toHaveBeenCalled();
    p.request();
    vi.advanceTimersByTime(300);
    expect(run).toHaveBeenCalledTimes(2);
    expect(p.status().lastError).toBeUndefined();
  });

  it('flush führt anstehenden Lauf sofort aus', async () => {
    const run = vi.fn();
    const p = new Publisher(run);
    p.request();
    await p.flush();
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(1);
    await p.flush();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('plant einen neuen Lauf, wenn während eines Laufs angefragt wird', () => {
    let p!: Publisher;
    let n = 0;
    const run = vi.fn(() => { if (n++ === 0) p.request(); });
    p = new Publisher(run);
    p.request();
    vi.advanceTimersByTime(300);
    expect(run).toHaveBeenCalledTimes(1);
    expect(p.status().pending).toBe(true);
    vi.advanceTimersByTime(300);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
