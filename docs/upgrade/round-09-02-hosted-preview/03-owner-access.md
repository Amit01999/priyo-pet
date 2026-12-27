# Owner demonstration access

Hosted access is pending project access and successful Preview deployment. The [deployment inventory](01-vercel-and-git.md) identifies both dashboard projects. Use your existing authorized Vercel account when opening the actual branch Preview URL. Access to Vercel’s protection screen is separate from signing in to PriyoPet.

| Account | Starting URL path on the verified frontend Preview origin |
| --- | --- |
| Super Admin and Administrator | `/admin/login`, then `/admin` or `/admin/workspace?view=overview` |
| Doctor | `/admin/login`, then `/admin/workspace?view=calendar` |
| Receptionist | `/admin/login`, then `/admin/workspace?view=clients&section=directory` or `/admin/workspace?view=billing&section=invoices` |
| Manager | `/admin/login`, then `/admin/workspace?view=reports&section=operations` |
| Customer | `/account/login`, then `/account/orders` or `/account/cart` |
| Public site | `/` and `/shop` |

Use only the existing six synthetic accounts. Their private access material is in the access-restricted `server/postgres.local/neon-staging/accounts.json` on the authorized workstation. Use the existing authenticator enrollment for privileged staff. Arrange client access through approved Vercel access and the owner’s secure credential channel. Do not share account credentials, MFA material or deployment protection links in GitHub, documentation, URLs or public chat.

The HTTPS review adapter on this workstation listens on loopback port 5188 and uses a local certificate. It exercises the compiled app and verified Neon staging, with a private browser setup. It is separate from the hosted review and does not grant client access. The staged business scenarios use synthetic records. Live checkout, campaign registration, messaging, clinical issue or dispensing actions and financial posting remain subject to their configured gates.
