# Review and push a development branch

The existing working branch is `feature/priyopet-crm-upgrade`. Keep both Vercel projects' Production branches confirmed in the dashboard before authorizing any push. Review automatic Preview builds and their dedicated configuration. The commands below are for a later authorized push.

```powershell
git branch --show-current
git remote -v
git status --short
git diff --check
git ls-files --others --exclude-standard
# Keep the existing feature branch or create the agreed new branch from this working tree.
git switch -c feature/priyopet-crm-production
# Stage explicitly reviewed paths. Repeat as needed.
git add -- <reviewed-path>
git diff --cached --name-status
git diff --cached --check
git commit -m "Prepare PriyoPet CRM Vercel preview"
git push -u origin HEAD
```

Review every staged path and retain existing work. Exclude local Vercel metadata, database clusters, credential files, generated ZIP/dump backups and browser profiles. Keep the application fonts, source, migrations, lockfiles and essential technical reports. Push to the selected development branch only after staged content and Vercel Production branch review. A development branch push may trigger both projects' automatic Preview build.

The repository inventory found no candidate file larger than 50 MiB. The largest was a 13.55 MiB historical owner-review ZIP. Keep the prior review package if it is part of the agreed handoff and omit it from the function bundle.
