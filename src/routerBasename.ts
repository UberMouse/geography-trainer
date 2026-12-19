/**
 * The router's basename for a Vite `BASE_URL`, which ends in a slash (`/` or
 * `/geography-trainer/`): the router wants none, and `/` stays `/`.
 */
export const routerBasename = (baseUrl: string): string => baseUrl.replace(/\/$/, '') || '/';
