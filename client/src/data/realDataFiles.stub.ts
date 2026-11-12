// A1: what production builds get instead of realDataFiles.ts (see vite.config.ts): no real data, ever.
export const realDataFiles: Record<string, () => Promise<unknown>> = {};
