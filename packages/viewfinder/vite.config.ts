import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// #923: the version badge reports the RELEASE version — the root package.json
// version bumped by chore(release) commits — not viewfinder's static 0.0.1.
const rootPkg = JSON.parse(
    readFileSync(resolve(__dirname, '../../package.json'), 'utf-8')
);

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [react()],
    envDir: '../../',
    define: {
        'process.env': process.env,
        __APP_VERSION__: JSON.stringify(rootPkg.version),
        // Set by CI (the deploy workflow exports RELEASE_SHA into the build);
        // empty in local dev, which the badge renders as "-dev".
        __RELEASE_SHA__: JSON.stringify(process.env.RELEASE_SHA ?? ''),
    },
    server: {
        host: true,
    },
    base: './',
    build: {
        sourcemap: false,
    },
    esbuild: {
        // Reduce memory usage and prevent service crashes
        target: 'es2020',
        keepNames: false,
        minifyIdentifiers: false,
        minifySyntax: false,
        minifyWhitespace: false,
    },
    optimizeDeps: {
        // Pre-bundle problematic dependencies
        include: ['@mui/icons-material'],
        // Reduce esbuild memory usage
        esbuildOptions: {
            target: 'es2020',
        }
    }
});
