# Existing hosting inventory

| Item | Evidence |
| --- | --- |
| Public website | Owner identifies `https://www.priyopet.com/` and confirms Vercel Pro. |
| Git repository | `Amit01999/priyo-pet` over the workstation SSH alias. Working branch `feature/priyopet-crm-upgrade`. Local `main` tracks `origin/main`. The production branch used by either Vercel project requires dashboard confirmation. |
| Frontend | Root `/`, React/Vite, `npm ci`, generated `dist/`. Existing legacy builds use public `VITE_API_BASE_URL`. |
| Backend | Root `server/`, Node/Express with a compiled JavaScript function at `api/index.js`. `npm ci` and `npm run build` produce `dist/` as function input. No static output-directory override. |
| Backend origin | `https://priyo-pet-zv4p.vercel.app/api`. The production frontend's public JavaScript contains the same API base as the repository `.env.example`. This verifies the browser configuration without invoking the API. Local project link metadata is absent. |
| Databases | Existing MongoDB Atlas is authoritative. Local PostgreSQL runs on ports 55432–55436. Candidate hosted provider is Neon. |
| Assets | Legacy product paths point to Cloudinary. PostgreSQL retains imported URL references. Public PostgreSQL uploads use the existing database-backed adapter. Private attachments use authorized database records and an optional direct S3 upload staging area. |

No dashboard settings, projects, deployment domains, Git remotes or production databases were modified.
