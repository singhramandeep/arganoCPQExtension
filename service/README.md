# Access service

Supabase project for access control, activity and messages. Not packaged in the `.vsix`. The secret key of Supabase is never stored here, in the extension or in the console.

Contract types and strict checks: `src/shared/service-contract.ts` (`contract: 1`).

## Free plan limits (checked 2027-01-01)

| Limit | Value |
| --- | --- |
| Database | 500 MB |
| Egress | 5 GB / month |
| Edge Function calls | 500,000 / month |
| Pause | After 1 week without activity |
| Automatic backups | None |

These match the access-control spec. Prefer database functions (PostgREST RPC) over Edge Functions so the Edge budget stays free. One combined `ext_sync` each minute for about 100 people is well under the call limit.

Traffic estimate from the trial: a plain RPC answer was about 77 bytes of headers. The access is sent only when it changed; the usual `ext_sync` answer is about 70 bytes and its headers. 100 people × 60 calls/hour × 8 hours × 22 days is about 1 million calls, so about 1 GB a month when each takes 1 KB. An answer of 5 KB each time would be over the 5 GB: keep `knownRevision` working.

## Schema and rights

- Put tables in a schema that is **not** exposed on the Data API.
- Enable row level security on every table, with **no** policy for the public (`anon`) key.
- For every function: `revoke all … from public`, then `grant execute` only to the roles that need it.
- `security definer` functions use a fixed `search_path` (empty or the private schema only).
- Extension functions take the **computer key** and resolve the person themselves. They never take a person ID.
- Console functions check the super admin and authenticator (`aal2`) in the database.
- The IP address is read only from `cf-connecting-ip` (see Trial below). Never from a field the extension sends, and never from the first element of `x-forwarded-for`.

## Files

| File | Holds |
| --- | --- |
| `migrations/0001_tables.sql` | Tables, in the schema `access` that the Data API does not expose |
| `migrations/0002_extension_functions.sql` | `ext_` functions for the extension, and the clean-up |
| `migrations/0003_console_functions.sql` | `admin_` functions for the console |
| `migrations/0004_daily_job.sql` | The clean-up each night (`pg_cron`) |
| `migrations/0005_console_pages.sql` | What the pages of the console read, and limits that keep the access readable for the extension |
| `migrations/0006_unconfirmed_computers.sql` | A computer with a **Different key** uses up nobody's AI limit and hides nobody's messages |
| `migrations/0007_dashboard.sql` | The dashboard and the Inbox, customer and type of each site, daily totals for 2 years, and days in India time |
| `migrations/0008_dashboard_corrections.sql` | Corrections of the dashboard: repeated searches, the reasons where libraries stopped, and a clean-up that no site name can stop |
| `test/` | `npm test` in this folder. A real Postgres inside Node (PGlite) with the roles and default rights of Supabase, so Docker is not needed. `npm run test:console` opens the console in Edge or Chrome, without a window, against the same database |

PGlite has one connection, so the tests cannot start two calls at the same moment. The lock in `ext_take_generation` has to be tried once on Supabase.

## How it is kept

Everything a computer sends belongs to an **installation** (one computer key); installation -> computer -> person. A merge or a split moves only that link, so activity is never changed or lost.

- A machine name that is known but comes with another key makes an installation that is not confirmed. It gets the access, but it changes no details of the computer, sees no activity, and its own activity is not shown to the person.
- An installation that is not confirmed uses up only its own AI limit, on top of what the confirmed ones used. Someone who deletes their key gets what is left of the limit again, and you see **Different key** each time.
- Active minutes are 60 bits for each hour, and lines are added up for each script and hour. A row for each minute would fill the 500 MB.
- After 90 days, whole days become totals, which stay 2 years. IP addresses go after 90 days.
- Limits of use: 200 new installations an hour for one address, and 20,000 events an hour for one installation.

## Set up a project

1. Authentication: switch registering off, and the authenticator app (TOTP) on.
2. Authentication > Users: add yourself, with **Auto Confirm User**.
3. Run `npm run service:setup` in the main folder. It runs the files of `migrations/` that are missing, makes you super admin and checks the result. It asks for an access token of your Supabase account, which is never saved; delete it afterwards. Run it again after an update that adds a file. Run it once more with another email for a second super admin.
4. Check that the schema `access` is not in the exposed schemas of the Data API.

## Functions for the extension

Called as `POST /rest/v1/rpc/<name>` with `{"payload": {...}}` and the publishable key.

| Function | Does |
| --- | --- |
| `ext_register` | Makes or finds the installation. Returns the access |
| `ext_sync` | Stores details, events and seen messages. Returns the access when `knownRevision` is not the current one |
| `ext_check_write` | Returns the access of this moment. `access.ts` decides from it |
| `ext_take_generation`, `ext_return_generation` | Take one generation, or give it back within an hour |
| `ext_my_activity` | Own computers, totals for each day, and the newest 500 events |

Errors have one of these messages: `unknown_computer` (register again), `unsupported_contract`, `invalid_request`, `too_many_requests`.

### Rules of the contract

- `ext_sync` carries the machine name and Windows user each time, so a renamed computer is seen, and the IDs of messages that were seen.
- The service checks each event alone. It stores the good ones and names the others in `refusedEvents`; the extension does not send those again. One bad event never blocks the rest.
- A lines event holds only what was added since the last one that was sent, with its own ID. The service adds them up for each script and hour. An event that arrives twice counts once.
- `generations` in an AI event is for Activity only. Limits count only what `ext_take_generation` took.
- `ext_my_activity` also returns the computers of the person. Both lists are empty while **Different key** is open.
- Fields for codes never take free text, because an error text or a prompt can quote customer data.
- An older extension refuses an answer with a field it does not know. So a new field needs a new contract number, and the service answers in the number that was asked.

## Functions for the console

Each asks `access.require_admin()` first and writes to the change log. Payloads are described above each function in `0003_console_functions.sql`, `0005_console_pages.sql` and `0007_dashboard.sql`.

## The console

`npm run console` in the main folder builds `console/` and opens it at `http://127.0.0.1:4178/`, on your computer only. At the first start it asks for the project URL and the **publishable** key, until `src/shared/service-address.ts` has them. At the first sign-in it shows a QR code for your authenticator app.

- It holds no secret. The database refuses every console function without a super admin and the authenticator.
- The sign-in is kept in the browser for 7 days from the code of the authenticator, never the password. Until then, anyone who can use your unlocked Windows account can open the console; **Sign out** ends it at once.
- `console/src/model.ts` uses `src/shared/access.ts`, the same code as the extension, so the grid shows what really counts.
- Names, machines and scripts come from users: HTML is made only with `html` from `console/src/html.ts`, which makes text of every value.
- The extension refuses a whole answer when one text in it does not fit the contract. So a new field that a super admin can fill in needs its limit in the database too (`0005_console_pages.sql`).
- The dashboard shows measured figures. **Hours saved** is an estimate: its minutes are assumptions that a super admin sets on the page (`estimateOf` in `console/src/figures.ts`).
- Days, weeks and months are in India time (`src/shared/india-time.ts` and `access.local_day`). An hour belongs to the India day in which it starts.

## Daily job

`0004_daily_job.sql` cleans up each night. Still open: an encrypted copy of the database, because the free plan has no backups. It must not run in this public repository, where its result would be public too.

## Trial result (ticket 01)

Run from this network on 2027-01-01 (Node, Node with `--use-system-ca`, and VS Code Electron). No project URL, key or real IP is stored in this file.

| Check | Result |
| --- | --- |
| Reachability with the publishable key | Pass (HTTP 200) |
| Safe IP header | `cf-connecting-ip` matches the edge address; forging it returns HTTP 403 |
| Spoofable headers | First value of `x-forwarded-for` and `true-client-ip` can be faked |
| Claude Code hooks | Can see Write/Edit and refuse `.bml`; other files allowed; crash/missing program allow; same `prompt_id` across several writes in one request |
| Shell writing a `.bml` | Hook sees the shell tool and path, does not refuse (known gap) |
| Copilot live refuse | Not run in this trial; GitHub documents command `preToolUse` crashes as **fail-closed**, so ticket 08 needs a wrapper that never crashes |
| VPN on / office network | Not run |

### What this means for later tickets

- **02**: store `cf-connecting-ip` only; rate-limit by that address on register and by computer on events.
- **04**: call the same RPCs from the extension; prove proxy/CA behaviour inside VS Code separately.
- **08**: Claude Code can refuse AI writes of `.bml`. Copilot needs a fail-open wrapper around any logic that might throw. Shell writes stay a known gap and count as large insert.
