# Round 9.2 · Protected PriyoPet Preview deployment

Hosted deployment is blocked by Vercel project access. The signed-in CLI account `beprobd` can access `bepros-projects` (Pro). CLI lookups for `www.priyopet.com` and `priyo-pet-zv4p.vercel.app` failed in that scope. The Vercel API also returned zero team projects linked to GitHub repository ID `1006734596`. GitHub’s public deployment records identify both PriyoPet projects in `amitkumar352573-gmailcoms-projects`, which the CLI reports as unavailable to `beprobd`.

| Deliverable | Result |
| --- | --- |
| GitHub | `Amit01999/priyo-pet`, local branch `feature/priyopet-crm-upgrade`, HEAD `33bfc62f17ad69dcfafaba272405e27c349d9ff6`. No Round 9.2 commit or push. |
| Frontend and backend Preview URLs | Pending access to both existing projects. |
| Vercel protection and hosted API readiness | Unverified. The local staging proxy passed its isolated checks. |
| Neon | `priyopet-staging`, project `still-rice-70119577`, branch `production` (`br-gentle-recipe-bo5gm0mx`), database `priyopet_release`, profile `staging`, `us-east-2`. |
| Six-role review | All six roles passed the rerun of 11 checks through loopback HTTPS backed by Neon. Hosted access for all six roles remains unverified. |
| Demo records | Six synthetic accounts, three clients and pets, three clinic appointments, two consultations, one vaccination record, one prescription draft, two pharmacy catalogue items, one supplier, one invoice draft and three shop orders. Pharmacy batches remain gated. |
| Builds and proxy | Frontend PostgreSQL release and backend production builds passed. Three local proxy tests, 12 existing backend release guard tests and Vercel configuration typechecking passed. Windows denied the Vercel CLI’s local builder cache symlink. Actual Vercel routing remains unverified. |
| Client demonstration | Hosted demo blocked. The local review adapter can be used on this workstation. |
| Remaining feature work | Can continue against isolated synthetic environments. See the [implementation tracker](../PRIYOPET_IMPLEMENTATION_TRACKER.md) for incomplete features and independent approval gates. |

- [Vercel and GitHub inventory, deployment isolation and resume steps](01-vercel-and-git.md)
- [Neon staging, demo records and verification](02-staging-verification.md)
- [Owner demonstration access guide](03-owner-access.md)

### Resume point

Sign the Vercel CLI in with the account that owns [the frontend](https://vercel.com/amitkumar352573-gmailcoms-projects/priyo-pet) and [the backend](https://vercel.com/amitkumar352573-gmailcoms-projects/priyo-pet-zv4p), or grant `beprobd` scoped access to both projects. Then verify current project, deployment and branch metadata before setting any Preview variables or publishing the development branch. Preserve the existing restricted Neon identity, enrolled MFA key and synthetic accounts.
