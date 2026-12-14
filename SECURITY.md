# Security policy

## Reporting a vulnerability

Please do not open a public GitHub issue for security problems.

Report privately through GitHub: **Security → Report a vulnerability** on this repository.
Include what you found, how to reproduce it, and what an attacker could do with it.

- We acknowledge reports within 3 working days.
- We aim to fix critical issues within 7 days and high issues within 30 days.
- We will tell you when it is fixed and, if you wish, credit you.

A dedicated security contact (email) will be published here before the pilot launch.

## Supported versions

Only the latest release on `main` receives security fixes during the MVP.

## Incident response (outline, spec §19)

1. **Detect**: alert, report or log anomaly (rate-limit spikes, permission denials,
   webhook signature failures; see `docs/adr/0002`).
2. **Contain**: revoke affected sessions or keys, suspend the affected tenant or
   integration, block the source.
3. **Assess**: what data, which tenants, since when. Use request ids in the logs.
4. **Fix and recover**: patch, rotate secrets, restore from backup if needed.
5. **Notify**: affected customers and, where the law requires it, the data protection
   authority (for example under Sri Lanka's Personal Data Protection Act, or GDPR),
   within the legal time limits.
6. **Review**: write up the cause and the follow-up actions.

The full runbook is docs/runbooks/incident-response.md (fill in its contacts before launch).
The pre-launch security review and its fixes are in docs/security-review.md.

## How the code protects data

See `docs/adr/0002-api-security-observability.md` for the controls in place and those
still planned.
