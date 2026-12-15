# Production security operations

This document records the security controls added for the Urban Business OS and the owner actions that cannot be completed safely through application code.

## Controls applied

- Public/anonymous execution has been revoked from the public-schema SECURITY DEFINER functions.
- Signed-in access remains for application helper functions whose bodies enforce the caller's identity and role.
- Trigger and event-trigger functions are no longer executable as RPCs by anon or authenticated; PostgreSQL continues to invoke them through their attached triggers.
- The one-off restore_store_inventory_20261206() routine is restricted to service_role. Never expose the service-role key to a browser or desktop renderer.
- The six functions reported with mutable search paths now have explicit, minimal search paths.
- Pull requests to main now have a CI workflow for locked dependency installation, lint, typecheck, tests and production build.
- Dependabot is configured for npm and GitHub Actions updates.
- CODEOWNERS identifies @bonface-eng as the owner for review of repository changes.

## Database verification

After applying migration 20261216000004_production_security_hardening, the live checks returned:

| Check | Result |
| --- | ---: |
| Public SECURITY DEFINER functions executable by anon | 0 |
| Trigger/event-trigger functions executable by authenticated | 0 |
| Mutable search-path functions among the six flagged | 0 |
| Inventory restore executable by authenticated | 0 |
| Inventory restore executable by service_role | 1 |
| Signed-in helper SECURITY DEFINER functions retained | 21 |

The remaining 21 signed-in helper functions are intentionally retained because the application and its RLS policies use them. Their presence in Supabase's generic advisor does not by itself prove a vulnerability; each still needs authorization regression testing before further restriction.

## Required account-owner actions

These controls require an account owner or project administrator:

1. **GitHub**
   - Enable branch protection or a repository ruleset for main.
   - Require pull requests and at least one approval; enable required CODEOWNERS review.
   - Require the CI status check before merging.
   - Block force pushes and branch deletion; restrict bypass to the owner only.
   - Review collaborators, outside collaborators, deploy keys, GitHub Apps and OAuth authorizations. Remove only identities that the owner has confirmed are unauthorized.
   - Enable secret scanning and push protection; review and remediate any historical secret alerts.

2. **Supabase**
   - Require MFA for every project and organization member.
   - Enable leaked-password protection in Authentication settings.
   - Review project members, personal access tokens, database passwords and API keys. Rotate only after checking every production consumer and preparing coordinated updates.
   - Keep the service-role/secret key server-only. Never place it in NEXT_PUBLIC_* variables, client bundles or desktop renderer code.
   - Review backups and point-in-time recovery availability; perform a restoration drill in a non-production project.

3. **Vercel**
   - Review team members, project collaborators, Git integrations, deploy hooks and connected apps.
   - Restrict production deployment to reviewed main changes and protect production environment variables.
   - Review recent deployments and audit events for unexpected actors or settings changes.

4. **Third-party integrations**
   - Keep integrations disabled unless explicitly approved by the owner.
   - Revoke old provider-side tokens and webhooks at their source; deleting code or environment-variable names does not invalidate provider credentials.
   - Do not restore Telegram or any other external integration without explicit approval, signed webhook verification and an owner-controlled secret.

## Important operating rules

- Do not paste passwords, service-role keys, database URLs, recovery codes or provider tokens into chat, issues or source code.
- Do not run broad credential rotations during business hours without a dependency inventory and coordinated deployment plan.
- Do not weaken RLS or change financial tables to resolve an application error. Fix the specific policy or server-side access path.
- Do not merge security changes until CI, role-based regression tests and a production-like preview have passed.
- A green CI run does not replace account-level access reviews, MFA, backups or incident monitoring.
