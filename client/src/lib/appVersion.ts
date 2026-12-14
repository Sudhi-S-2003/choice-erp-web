// The web app's version, shown in the about line (components/AboutLine.tsx): package.json's version, put in at build by
// vite.config.ts (`define`). The image build refuses a tag (APP_VERSION) that differs from package.json, so this is the
// version of the image that runs.
declare const __APP_VERSION__: string;

export const APP_VERSION: string = __APP_VERSION__;
