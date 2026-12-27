# Frontend Vercel settings

Use the existing frontend project, the repository root, Vite preset and Node 22.x. The programmatic `vercel.ts` specifies `npm ci`, output `dist`, and selects the appropriate build. Legacy production keeps its existing `VITE_API_BASE_URL`. Configure the PostgreSQL profile explicitly with `PRIYOPET_WEB_RELEASE_PROFILE` and a separate HTTPS `PRIYOPET_WEB_API_ORIGIN`. Use `staging` for Preview and `production` only after cutover authorization.

The release build uses browser-relative `/api`. The first rewrite forwards API requests to the matched backend origin. The SPA fallback excludes the API, design preview, assets and files. Preview uses a server-side deployment protection header reference. Refresh cookies stay with the frontend host and the relevant staff or customer auth path. Keep provider credentials and the Preview bypass token out of all `VITE_` variables.

Use the stable branch URL to open protected Preview. Confirm refresh/navigation on the selected frontend URL for `/admin/login`, `/account`, shop and campaigns. Test API JSON errors and absent asset 404s, browser reload, sign out and role switch. Reconfirm backend paths, public fonts and authorized downloads in the actual Preview. [Vercel rewrites](https://vercel.com/docs/routing/rewrites) · [Programmatic configuration](https://vercel.com/docs/project-configuration/vercel-ts)
