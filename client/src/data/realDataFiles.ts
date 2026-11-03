// A1: the local real dataset (scripts/build-real-data.py → src/data/real/*.json, git-ignored). Lazy: each file
// is its own chunk, loaded only when a real-data book is opened. A checkout without the folder gets an empty
// map. Production builds never use this module: vite.config.ts swaps it for realDataFiles.stub.ts, so no
// real data can reach `dist` or the public site (scripts/check-dist.mjs verifies the built files).
export const realDataFiles = import.meta.glob<unknown>('./real/*.json', { import: 'default' });
