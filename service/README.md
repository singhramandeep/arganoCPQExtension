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

Traffic estimate from the trial: a plain RPC answer was about 77 bytes of headers. Real `ext_sync` answers will be larger (rules and messages). At 100 people × 60 calls/hour × 8 hours × 22 days, even 5 KB answers stay under about 0.6 GB/month of response traffic.

## Schema and rights

- Put tables in a schema that is **not** exposed on the Data API.
- Enable row level security on every table, with **no** policy for the public (`anon`) key.
- For every function: `revoke all … from public`, then `grant execute` only to the roles that need it.
- `security definer` functions use a fixed `search_path` (empty or the private schema only).
- Extension functions take the **computer key** and resolve the person themselves. They never take a person ID.
- Console functions check the super admin and authenticator (`aal2`) in the database.
- The IP address is read only from `cf-connecting-ip` (see Trial below). Never from a field the extension sends, and never from the first element of `x-forwarded-for`.

## Tables (ticket 02)

| Table | Purpose | Kept |
| --- | --- | --- |
| people | Person, group, reviewed flag | While the person exists |
| computers | Machine name, key hash, Windows user, typed name, email, editor, versions, first/last seen | While the computer exists |
| computer_history | Earlier values of name, email, Windows user, machine name, with dates | 90 days for IP; other history with the computer |
| ip_history | IP per computer, with dates | 90 days |
| groups | Group names | While the group exists |
| access_rules | Level and permissions for person, group or everyone, optional host | Until removed |
| access_for_new | Level for New people | One row |
| switches | Permission off for everyone or a version range, with reason | Until removed |
| minimum_version | Lowest allowed extension version | One row |
| messages | Title, text, optional https link, end date, audience | Until removed or past end |
| message_seen | Who has seen a message | With the message |
| activity_events | Detailed events (idempotent by client id) | 90 days |
| activity_totals | Totals per person and day | 2 years |
| generation_uses | Taken generations for the day/month | Current periods |
| change_log | Every console change | Forever (append only) |
| super_admins | Console sign-in subjects | While appointed |

Exact columns land in the migrations of ticket 02.

## Functions for the extension

| Function | Does | Execute |
| --- | --- | --- |
| `ext_register` | Machine name, Windows user, name, email, new key. Returns state and access | `anon` (publishable key) with rate limits |
| `ext_sync` | Accepts events; returns access and messages when something changed | same |
| `ext_check_write` | Live answer for one host and permission; includes the rules for this person | same |
| `ext_take_generation` | Reserve one generation | same |
| `ext_return_generation` | Give a generation back when there was no answer | same |
| `ext_my_activity` | Own activity; empty while **Different key** is open | same |

Every request and answer uses `contract: 1` from `service-contract.ts`. The service returns the **rules** that concern this person; `src/shared/access.ts` (ticket 07) alone decides allow/deny from them.

### Rules of the contract

- `ext_sync` carries the machine name and Windows user each time, so a renamed computer is seen, and the IDs of messages that were seen.
- The service checks each event alone. It stores the good ones and names the others in `refusedEvents`; the extension does not send those again. One bad event never blocks the rest.
- A lines event holds only what was added since the last one that was sent, with its own ID. The service adds them up for each script and hour. An event that arrives twice counts once.
- `generations` in an AI event is for Activity only. Limits count only what `ext_take_generation` took.
- `ext_my_activity` also returns the computers of the person. Both lists are empty while **Different key** is open.
- Fields for codes never take free text, because an error text or a prompt can quote customer data.
- An older extension refuses an answer with a field it does not know. So a new field needs a new contract number, and the service answers in the number that was asked.

## Functions for the console

Named in tickets 11–12. Each checks `aal2`. Registering new super admins stays off.

## Daily job

A scheduled request keeps the free project from pausing, and writes an encrypted copy of the database (no automatic backups on the free plan). Ticket 02 builds this.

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
