import { e2eConfig } from './scripts/e2e-config';
import { checkInstalledBrowser } from './scripts/e2e-preflight';

// Stop before anything builds when the Nix browsers lack the build this Playwright expects (TLG-14).
// The config itself is built in scripts/e2e-config.ts, which the unit specs import instead: this
// file is only for Playwright, so the check always runs here and no env var skips it (TLG-C03).
checkInstalledBrowser(process.env);

export default e2eConfig(process.env);
