# Phase 3: mail triggers and Initiative

## Mail triggers

**Shape.** A new `Schedule` kind: `{ kind: 'mail'; query: string; everyMinutes: number }`. `query` is
Gmail search syntax (`from:`, `subject:`, `label:`). `everyMinutes` defaults to 15, minimum 5.
Per-routine state `mailWatch: { since, seenIds, failures, authFailures, nextCheckAt, lastCost }` is saved with
the routine.

**Where the mail comes from.** A `MailSource` port with two implementations, chosen per check:

| Source | Used when | Plan tokens per check |
| --- | --- | --- |
| `gmail` CLI (`~/.gemini/antigravity/bin/gmail readonly search … --json`) | `gmail auth status` says logged in | none |
| Antigravity (the model runs the same read-only search and replies in strict JSON) | otherwise | one short turn on the fast model |

The CLI only has credentials inside Antigravity's terminal, so out of the box Nimbus uses the Antigravity
path. Running `gmail auth login` once makes every check token-free. Studio and the README say which one is
in use.

**Running.** Mail checks run outside `_tick`'s sync loop, one per routine at a time. A message fires once:
its id is added to `seenIds` and saved before the run starts. A new routine only sees mail after it was
switched on (`after:<epoch seconds>`). The run prompt carries only From, Subject and Date, fenced as
untrusted data, with the rule that the bot must not send or reply without the user's OK.

**Never sends on its own.** A mail routine only runs while the approval gate (the PreToolUse hook) is
installed; without it the routine pauses with that reason. The gate holds every send for a click.

**Failures.** Exponential backoff from the interval up to 6 hours. Three auth failures in a row
pause the routine with the reason.

## Initiative

**Shape.** `settings.initiative: { enabled, at, maxPerBotPerDay, dismissCooldownDays }` (defaults on,
09:00, 3, 30). Per bot: `project.initiativeMuted`. Offers live in `state.offers`:
`{ id, projectId, key, title, action, why, createdAt, status: 'open' | 'accepted' | 'dismissed', decidedAt }`.

**Scan.** Once a day at `at`, catching up once after sleep (same `isClockDue` as routines). Each
unmuted bot gets one read-only turn asking for JSON `{ "offers": [{ key, title, action, why }] }`.
`parseOffers` validates the reply where it comes in: a malformed reply yields no cards and a logged reason.

**Filtering (pure, `admitOffers`).** Drop a finding whose `projectId:key` is open or accepted, or was
dismissed less than `dismissCooldownDays` ago. Keep at most `maxPerBotPerDay` new offers per bot per
local day. Nothing new means no card and no notification.

**Acting.** Accept starts a normal run of `action` in a new thread for that bot. Dismiss records the
time. Nothing runs without the click.

## Proof

- Behavior tests through the public APIs: `RoutineScheduler` with a scripted `MailSource`, `Initiative`
  with a scripted ask port, and the pure parsers and filters.
- A live E2E on the compiled code with the real store on a throwaway data folder: runs are recorded,
  not sent to Antigravity.
