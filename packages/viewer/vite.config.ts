import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: '../../out',
  server: { fs: { allow: ['../..'] } },
});
