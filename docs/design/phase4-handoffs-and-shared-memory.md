# Phase 4: hand-offs and shared memory

Roadmap rows:

- **Hand-offs.** @mention another bot in a thread; the receiving bot works in its own thread and replies
  back; handoffs show in both threads, with loop and depth limits. Done when a Files Bot to Inbox Bot
  handoff runs in a scenario test and a cycle between two bots is stopped.
- **Shared memory.** An "about me" memory read by every bot, alongside each bot's own memory; "remember"
  from any thread can write to either. Done when a preference set in one bot is used by another in the
  next conversation.

## Shared memory

**Shape.** One file, `<dataDir>/about-me.md`, next to the per-bot files in `<dataDir>/memory/<bot>.md`.
It sits outside `memory/` so no bot name can ever slug to it.

**Read.** Every new conversation's profile carries both files: the shared one first, then the bot's own,
each capped (4,000 and 6,000 characters). A conversation that is already open gets the shared file again,
prepended to the next user message, when it changed since that conversation last saw it (a hash in the
bot's session). So a preference set in the Files Bot reaches the Inbox Bot's next turn, not only its next
conversation.

**Write.** The bot writes either file with `os_fs_write`, as it already does for its own memory. The
profile says which goes where: facts about the user and preferences that hold everywhere go to the shared
file; rules for this bot's job go to its own file; "for all bots" / "everywhere" means shared. Studio and
the gateway write through `writeMemory`, which validates at the boundary (text only, size cap, no NUL)
and writes atomically (temp file, then rename).

**Concurrency.** Two bots writing the shared file in the same second is possible but rare (it takes two
"remember"s at once). The profile tells the bot to read the file right before rewriting it. A lock would
need the bot to cooperate through a tool we do not own, so we accept last-writer-wins and say so.

## Hand-offs

**Shape** (`backend/handoffs.ts`):

```ts
type HandoffStatus = 'running' | 'waiting' | 'done' | 'failed' | 'refused';
interface Handoff {
  id: string; key: string;                 // key = what asked for it; the same key never starts twice
  initiator: 'user' | 'bot';
  fromProjectId: string; fromThreadId: string;
  toProjectId: string; toThreadId: string | null;
  task: string; chain: string[];           // project ids from the first bot to the receiver
  status: HandoffStatus; reason: string | null;
  createdAt: string; finishedAt: string | null;
}
```

`state.handoffs` keeps the last 200. A receiving thread records `thread.handoffId`, so a reply from it
knows its chain.

**Who can start one.**

1. *The user*: a message that @mentions another bot by name (`@Inbox Bot …`, longest name wins,
   case-insensitive). The current bot does not run; the mentioned bot gets the message plus the last few
   messages of this thread as context. The chain starts fresh: `[current, mentioned]`.
2. *A bot*: its reply holds `<handoff to="Inbox Bot">task with everything they need</handoff>`. Nimbus
   strips the block from the reply the user sees and starts the handoff. At most 3 per reply. The chain
   is the thread's chain plus the receiver. The profile lists the other bots by name only when hand-offs
   are on and there is another bot.

**Limits** (pure `planHandoff`, a table of refusals): unknown bot, the bot itself, a bot already in the
chain (cycle), chain longer than `maxDepth + 1` (default depth 3), or hand-offs switched off. A refusal
is recorded and shown in the asking thread with the reason; nothing runs.

**Running.** The receiving bot works in a new thread of its own (`From Files Bot · <task>`), created
without switching what the user is looking at. Its prompt says who handed it over and that anything
outward-facing still needs the user's OK; the approval gate applies as for any turn. When it answers,
the reply is posted back to the asking thread, marked as a handoff reply. A turn that ends pending
(background work, an approval, a question) is posted back as "waiting", and the result is posted back
when the work lands. The asking bot is not woken by the reply: that keeps cost bounded and makes
ping-pong impossible without the user.

**Crash and retry.** The handoff record is saved before the receiving run starts. A handoff still
`running` when Nimbus starts was cut off by a restart: it becomes `failed` with that reason and the
asking thread is told. The key (`<message id>:<n>` for a bot, `<user message id>` for a mention) keeps a
re-delivered reply from starting it twice.

**Settings.** `settings.handoffs: { enabled: true, maxDepth: 3 }` (maxDepth 1–5), validated like the
Initiative settings.

## What we leave out

- The asking bot does not automatically continue with the reply. If users want that, it is one more
  turn per handoff and needs its own cost note.
- No parallel fan-out beyond 3 per reply.

## Principles applied

- Model the domain: a `Handoff` record with a status union and a refusal table, not flags on messages.
- Boundary discipline: mentions, handoff blocks, settings and memory writes are parsed once where they
  enter; the coordinator trusts the parsed types.
- Idempotency: every handoff has a key; the record is saved before the run; a restart reconciles
  `running` records.
- Separate before serializing: each bot keeps its own memory file; only the one fact set that is
  genuinely shared ("about me") is shared.
