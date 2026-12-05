# Phase 6: a lead that works like a colleague, and teams that can work while you are away

Nimbus already has hand-offs, shared memory with compare-and-swap writes, bot teams with a Chief of Staff, and a permission guard. What it does not yet do is the way a lead agent actually works: say it has the job, split the goal, hand pieces to other bots in the background, track them, collect the results, and come back with a clear finish — including when the person is not at the computer.

This phase adds that, on top of the Phase 4/5 machinery. It does not restyle TK's UI, delete the guard, or unlock secrets.

## What this adds

1. **Lead runs.** A short acknowledgement is posted at once; longer work continues in the background. The lead tracks each piece as a task, hands non-trivial chunks to worker bots (in parallel, with a cap), posts brief milestone updates, and delivers one clear final result. Lasting facts still go through shared memory. Existing routines keep working; in Autonomous mode they are no longer held for an OK.
2. **Goal and roadmap.** Each bot (and each team, on the lead) has a persistent goal and a roadmap of milestones and tasks, with statuses and a one-line update, visible in Studio in the existing styles.
3. **Autonomous mode.** An explicit setting the user turns on. While it is on, the permission guard does not ask and does not block category Never / Ask / opaque / built-in-ask — so sends, file actions and tools can run unattended. Locked secrets and Nimbus's own control files stay locked. Every bypassed action is written to the audit log. A kill switch turns the mode off and stops running work. New installs stay on today's defaults.

## Decision: when the asking bot is woken (revises Phase 5, Decision 2)

Phase 5 said the asking bot is never woken by a hand-off reply, and that there is no setting for it. That remains the default for an ordinary hand-off: a user `@mention`, or a single hand-off in a normal thread. The reply is still posted into the asking thread, and the person continues it if they want.

**A lead run is the exception.** When a lead (or any bot that started a job of several sibling hand-offs) is collecting that job, Nimbus waits until every sibling has finished, failed, or been canceled, then wakes the lead **once** with those results wrapped as data, not instructions, so it can write the final report. The lead is not woken for each individual reply. A synthesis turn may hand off again only within the existing depth cap; a further collect starts only if that turn itself opens a new sibling group.

Without this, a Chief of Staff cannot actually "check the work and give the user one short report" — today the pieces just arrive in the thread and sit there. The untrusted-content risk that motivated Phase 5 is reduced by doing one collect turn, wrapping results as data, and keeping the depth cap. The person still sees every reply and the final report in the same thread.

There is no general "always auto-continue" toggle. Collect is part of a lead run, not a new way for two bots to ping-pong.

## Lead runs

A lead run starts when the person messages a team lead (today: a bot from a team lead template, currently Chief of Staff), or any bot while Autonomous mode is on, and the message is not a short, single-line question.

1. **Acknowledge at once.** Nimbus posts a short assistant message to the thread (a warm one-liner, using the existing cloud voice) and returns the composer to the person so they can leave or keep talking. The long work does not block the thread.
2. **Plan as tasks.** A job is recorded on the lead's thread. Each piece of work is a task with a title, a status (`queued`, `in_progress`, `for_review`, `done`, `canceled`), a one-line status update, and a body: goal, plan, and results. The lead's first background turn fills the plan and emits `<handoff>` blocks as today. Existing hand-off records and compare-and-swap memory are reused.
3. **Workers in parallel.** Hand-offs from one reply already start together. The cap per reply becomes `maxParallel` (default 4, range 1–6), replacing the hard `3`. Status is tracked on the job and on the roadmap tasks (linked by hand-off id).
4. **Milestone updates, not narration.** When a worker finishes or a milestone changes, the lead thread gets a short line (what changed, what is still running). Not a tool-by-tool diary.
5. **Collect and finish.** When the sibling group is terminal, the lead is woken once, as above, and posts the final result clearly. If the lead was waiting on an approval and Autonomous is off, the job stays `for_review` until the person answers in the worker's thread; then collect continues.
6. **Memory and routines.** "Remember" still goes through `os_memory_write`. Scheduled routines already exist; Autonomous mode is what lets them act outward without an OK.

A Stop on the running thread, or the Autonomous kill switch, cancels the job and its in-flight hand-offs, and marks running tasks `canceled`.

## Goal and roadmap

One file per bot, `<dataDir>/roadmap/<projectId>.json`, read and written with the same compare-and-swap lock as memory (`os_roadmap_read` / `os_roadmap_write`; plain file writes to that folder are refused with a pointer to those tools). A team uses the lead bot's file.

Shape:

- `goal` — what this bot or team is for, in a few lines.
- `milestones[]` — title, status (same set as tasks), one-line `update`.
- `tasks[]` — title, status, `update`, `goal`, `plan`, `results`, optional `assignee` (bot name), optional `handoffId` and `milestoneId`.

Studio shows the goal, the milestones, and the open tasks on the existing Teamwork inspector, in the current card styles, as a first-pass mount for TK. The lead is told to keep the file current as work proceeds.

## Autonomous mode

A small file, `<dataDir>/autonomous.json` (`{ enabled, enabledAt }`), so the approval hook, the OS MCP server and the hub can read it without opening `nimbus-state.json` (which holds secrets). The file is a control path: bots cannot turn the mode on or off. Studio writes it only from the user's toggle or the kill switch.

`decide()` keeps the locked check first. If Autonomous is on and nothing is locked, it returns `allow` with code `autonomous`, and the audit log records the tool, the target and that it was not asked. Category Never, user never-rules, Ask, opaque commands and built-in ask-first lists are all bypassed for the duration. They come back the moment the mode is off. The guard functions stay in the tree; this is a branch in `decide`, not a deletion.

The UI shows a clear banner while the mode is on, and a Stop / turn-off control that: writes `enabled: false`, cancels in-flight turns and lead jobs, and leaves a line in the audit log. The composer Stop button still stops the current thread.

Default for a new install: the file is absent, which means off, and today's permission defaults are unchanged.

## What we will not do in this phase

- Restyle TK's components, or rewrite the inspector.
- Delete or weaken locked-secret rules, or let a bot edit `autonomous.json`, `permissions.json`, or Nimbus state.
- Silently turn Autonomous on, or change defaults for new installs.
- Wake the asking bot after ordinary one-off hand-offs.
- Ship a version bump unless the rest of the app is ready to call this out; the user can do that later.

## Proof

- Unit tests: task/roadmap parse and status changes; CAS writes and a refused raw write; `decide()` still denies locked paths when Autonomous is on, and allows a send/file/opaque action only then; lead-job collect wakes once after all siblings finish and does not wake on a single ordinary hand-off; stop cancels a running job.
- Typecheck on every commit.
- `test:bot` and the existing permission / hand-off suites.

## How the person turns it on

In Studio, Teamwork or Settings: **Autonomous mode**. The banner stays visible until they turn it off or hit Stop. They should only turn it on when they trust the bots to act on their computer and accounts while they are away.
