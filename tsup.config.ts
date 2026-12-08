import { defineConfig } from 'tsup';

export default defineConfig([
    {
        // Browser entry: the component and hook. Marked as a client module for React Server Components (Next.js App Router).
        entry: { index: 'src/index.ts' },
        format: ['esm'],
        dts: true,
        sourcemap: true,
        clean: false, // the build script empties dist/ first; cleaning here would race the server build
        target: 'es2020',
        banner: { js: "'use client';" },
    },
    {
        // Server entry: the API proxy helper. No React, no 'use client'.
        entry: { server: 'src/server/index.ts' },
        format: ['esm'],
        dts: true,
        sourcemap: true,
        clean: false,
        target: 'es2020',
    },
]);
