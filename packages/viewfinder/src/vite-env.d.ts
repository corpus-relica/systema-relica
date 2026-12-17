/// <reference types="vite/client" />

// Build-time constants injected via vite `define` (#923).
// __APP_VERSION__ is the ROOT package.json version (the release version);
// __RELEASE_SHA__ is the short git sha from CI's RELEASE_SHA env, or "" locally.
declare const __APP_VERSION__: string;
declare const __RELEASE_SHA__: string;
