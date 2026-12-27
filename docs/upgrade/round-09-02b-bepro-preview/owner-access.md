# BePro staging owner access

Open the [protected frontend Preview](https://priyopet-frontend-git-crm-bepros-projects.vercel.app/) with an authorized BePro Vercel account. The [backend Preview](https://priyopet-backend-git-crm-bepros-projects.vercel.app/api/readiness) is independently protected. Staff and customer application credentials are separate from Vercel sign-in. The official owner or operator should share the six existing synthetic accounts through the private credential channel and use their existing MFA enrollments. On the authorized workstation, staging access material is under `server/postgres.local/neon-staging/`, which is outside Git and deployment uploads.

| Role | Staging paths |
| --- | --- |
| Super Admin or Administrator | `/admin/login`, then `/admin/workspace?view=overview` |
| Doctor | `/admin/login`, then `/admin/workspace?view=calendar` |
| Receptionist | `/admin/login`, then `/admin/workspace?view=clients&section=directory` or `/admin/workspace?view=billing&section=invoices` |
| Manager | `/admin/login`, then `/admin/workspace?view=reports&section=operations` |
| Customer | `/account/login`, then `/account/orders` or `/account/cart` |

The owner can complete Vercel login in the isolated Chrome window opened for this deployment and leave the Preview tab open for hosted verification. The staged synthetic order history includes a verified delivered invoice, a pending order and a rejected order. Paid checkout, approved stock posting, prescription issuance and dispensing, live notifications and private object storage remain subject to existing independent policy and configuration gates. See [remaining implementation and owner decisions](../round-08-01-vercel-readiness/12-release-blockers.md).
