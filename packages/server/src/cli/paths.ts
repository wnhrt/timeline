import { resolve } from 'node:path';

/** CLI-Pfade beziehen sich auf das Verzeichnis, aus dem npm gestartet wurde. */
export const fromCwd = (p: string): string => resolve(process.env.INIT_CWD ?? process.cwd(), p);
