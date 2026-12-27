# PriyoPet Round 6.1 functional UI refinement

This review covers the isolated PostgreSQL application with persisted synthetic data. The functional app runs at [port 5176](http://127.0.0.1:5176/), the API at [port 4406](http://127.0.0.1:4406/api/readiness), and the separate prototype at [port 5187](http://127.0.0.1:5187/design-preview). PostgreSQL listens on loopback port 55432. MongoDB remains authoritative for the operational platform.

- [Issue closure and verification](issue-closure.md)
- [Before-and-after comparison](before-and-after.md)
- [Functional screen inventory](screen-inventory.md)
- [Owner review PDF](priyopet-round-06-01-owner-review.pdf)
- [Screenshot archive](priyopet-round-06-01-screenshots.zip)
- [Browser verification summary](verification.json)

| Dashboard | Functional screenshot |
| --- | --- |
| Super Admin | [Platform administration](after/superadmin-overview.jpg) |
| Administrator | [Practice overview](after/admin-overview.jpg) |
| Doctor | [Care workspace](after/doctor-overview.jpg) |
| Receptionist | [Front desk](after/receptionist-overview.jpg) |
| Manager | [Business performance](after/manager-overview.jpg) |
| Customer | [Account overview](after/customer-overview.jpg) |

The walkthrough includes [desktop POS](after/interaction-pos-preview.jpg), [Bengali mobile POS](after/interaction-pos-mobile-bn.jpg), [saved invoice draft](after/interaction-pos-saved-draft.jpg), [catalogue error feedback](after/interaction-pos-catalogue-error.jpg), [consultation](after/doctor-consultation.jpg), [prescription version](after/interaction-prescription-version.jpg), [weekly calendar](after/receptionist-appointment-week.jpg), [report breakdown](after/interaction-report-columns.jpg), and [batch movement history](after/interaction-batch-movements.jpg).
