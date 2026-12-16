# Guest demo operations

Guest access uses a separate, opaque HttpOnly Secure host-only cookie; it does not turn off email verification for registered users. Guest users have no password, no Better Auth session, and unverified placeholder email addresses. Authorization accepts them only through an unexpired demo session, with existing membership checks and a restricted mutation allowlist.

Runtime configuration:

- `AUTOCAM_GUEST_DEMO_ENABLED=true` enables new guest sessions. Set it to `false` to close guest access later; registered users retain normal access.
- `AUTOCAM_GUEST_DEMO_FUSION` decides what the demo is, per site (`lib/demo/mode.ts`):
  - Unset (default): the tour only. Every arrangement and CAM result is a saved one, so no Fusion server does any work, and guests cannot start Fusion jobs. Finishing or skipping the tour deletes the demo team, its files and the guest, and ends the guest session (`/demo/done`). A signed-in user's demo team is deleted the same way; their account stays.
  - `true`: after the tour the visitor keeps the demo workspace and can send their own parts to the hosted runner (`AUTOCAM_DEMO_RUNNER_KEY_ID`), within the limits below. The workspace lasts until the guest expires, or the visitor keeps it with `/demo/keep`.

  The two sites run the same build and differ only here: the team site leaves it unset, and the self-hosted site, whose visitors may use its runner for custom parts, sets it to `true`.
- `TURNSTILE_SITE_KEY`: the public widget key, returned by the demo access endpoint.
- `TURNSTILE_SECRET_KEY`: server-only Siteverify secret, never committed or sent to visitors.
- `BASE_URL`: canonical HTTPS origin. Turnstile tokens must match its exact hostname and the requested action (`demo-start` or `demo-live`). Verification fails closed on missing credentials, provider failure, mismatched action/hostname, or invalid/reused/expired tokens.
- `API_KEY_DIGEST_SECRET` is required. `AUTOCAM_DEMO_RUNNER_KEY_ID`, `AUTOCAM_DEMO_SOURCE_TEAM_ID` and `AUTOCAM_DEMO_SOURCE_MACHINE_ID` are needed only with `AUTOCAM_GUEST_DEMO_FUSION=true`.
- In local development (`next dev`), Cloudflare's public Turnstile test keys are accepted, so the demo opens without a real widget. Production builds never accept them.

Apply `drizzle/20261023_guests.sql` using the DB administrator role, then grant SELECT/INSERT/UPDATE/DELETE on demo_guests and demo_limits to the existing app role. This migration only adds tables/indexes.

Current server-side limits:

- Sessions expire after 24 hours; 3 new sessions per network per UTC day, 100 globally per day, at most 100 unexpired guest identities.
- A second Turnstile check enables the guest's first live Fusion job.
- One pending/running Fusion job per guest; 6 processing steps per guest/day, 12 per network/day, 60 globally/day. Arrangement and CAM each count as a step, including accepted runs that later report geometry errors.
- New guest jobs are refused while the total application queue has 10 pending/running jobs. Existing registered-user jobs keep their normal behavior.
- Part uploads up to 20 MiB, 20 uploads per guest/day, 40 per network/day, 200 globally/day. The request stream is capped before multipart parsing; failed mutations also count toward a 40/guest/minute and 60/network/minute request limit.
- Turnstile verification attempts are limited to 20/network/minute and 300 globally/minute.
- Quotas live in PostgreSQL, count atomically, and survive restarts, job deletion, and changing guest cookies. Network addresses are HMAC-hashed, using the existing server secret. NPM must overwrite X-Real-IP; untrusted X-Forwarded-For is never used. The app's direct port must not be publicly exposed.

Instrumentation runs cleanup after startup and every 15 minutes, in batches of 20 expired guests. Access ends at expiry even before the next cleanup batch. Cleanup removes the guest's team, files, jobs, drafts and identity. It waits while an existing runner claim has a live lease. Runner claims exclude expired guest workspaces. Daily/short-window counters are retained independently of guest identities until their own expiry, preventing cookie-reset bypasses.

`/demo/keep` links the workspace to a signed-in, email-verified account only when that browser still holds the unexpired guest cookie. It preserves files and job IDs, transfers drafts, revokes the guest cookie, and removes the guest identity. Accounts that already have a demo workspace receive a clear conflict instead of losing either workspace.

The guided walkthrough runs on the material's nest page. Visitors upload the battery plate (`public/demo-assets/battery-plate.dxf`); two robot samples (`robot-gusset.dxf`, `robot-mounting-rail.dxf`) are already in the workspace, and the nest lays all three out on a 24 × 48 in sheet. When the visitor sends that sheet to CAM, its layout check and CAM use the checked three-part fixture in `lib/tutorial/multi-part.json` and `public/demo-assets/multi-part-*` instead of the Runner; the CAM shows as running for 2.2 seconds. Both responses are stored immediately, so these rows are never pending work for Fusion. The part files' hashes, the sheet size and stock, the machine, the tool selection and the tool library must match; changed inputs fail without falling through to live processing. The saved programs come from the fixture's own layout, not the visitor's nest. Tube processing and other materials are blocked until the walkthrough is finished. Normal custom-part processing after the tour retains Turnstile and the existing guest limits.

The three-part fixture was generated once with the actual hosted runner (arrangement 79, CAM 80 on the isolated test workspace) from the robot export: battery plate, p0990 gusset, p0996 mounting rail. Its PNG, review document, three NC programs and manifest are the same verified output, reused across sessions with remapped internal part IDs. The sample DXFs are the top faces of those STEP parts, so the nest uses the same outlines.
