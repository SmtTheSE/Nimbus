# Voice mode: talk to your bots from the phone

Status: design, not built yet.

## Goal

Talk to Nimbus the way Grok voice works: tap, speak, hear an answer in about a second, interrupt it
mid-sentence. When the request is real work ("plan my Tokyo trip and make a report"), the voice hands
it to a Nimbus bot on the computer, reads out the live checklist as the job moves, and speaks the
result. It costs nothing to run.

## How Grok does it, and what we take from it

- One speech-to-speech model over a two-way stream (no speech-to-text, then text model, then
  text-to-speech chain). That gives sub-second answers and lets you barge in.
- It does work through tools while talking.
- Sessions are capped in time, so the client reconnects without the user noticing.

Nimbus does the same with **Gemini Live** (native audio, free tier of the Gemini Developer API):

- The user makes a free key in Google AI Studio (no card) and pastes it in Settings, Phone, Voice.
  Kept in the 0600 remote config, never logged, never sent to the phone. Nimbus never makes the key.
- Free tier note shown next to the field: Google may use free-tier audio to improve its products.
- Model name comes from one constant (the native-audio model changes often); checked on Connect.

## The two hard constraints

1. **Phones only give the mic to https pages.** The Wi-Fi page is http, so it cannot use the mic.
2. **Telegram bots cannot hold voice calls.**

So voice lives in a **Telegram Mini App**: a page opened inside Telegram from a Voice button. Mini
Apps must be https, and Telegram gives them the mic.

## Pieces

```
Phone (Telegram Mini App, https)          Cloudflare Worker (share-service)      Nimbus on the computer
  mic -> 16 kHz PCM -------------------->  (not in the audio path)
  <----------- 24 kHz PCM audio  <======= Gemini Live, direct, ephemeral token ====
  tool calls, checklist  <------------->  Durable Object relay  <-------------->  outgoing WebSocket
```

1. **Mini App page**, served by the share-service Worker (same domain, already deployed):
   - Full-screen voice screen: the bot's mascot as the "orb" (idle, listening, speaking, working
     moods drawn from the same faces the phone page uses), live captions, the job checklist, a
     big mute button, hang up.
   - Mic through `getUserMedia` + an AudioWorklet that sends 16 kHz PCM; playback of 24 kHz PCM with
     instant stop on barge-in (Gemini Live sends `interrupted`).
   - Talks to Gemini Live directly with a **short-lived token** that Nimbus mints with the user's
     key (one session, a few minutes to start). Audio never passes through Cloudflare or the computer.
2. **Relay (Durable Object, Workers free plan)**:
   - Nimbus keeps one outgoing WebSocket to it, like Telegram long polling: nothing on the computer
     is opened to the internet.
   - The Mini App joins with Telegram `initData`; the Worker checks its HMAC against the bot token
     hash Nimbus registered, and only the paired chat id is let in.
   - Carries small JSON only: token requests, tool calls, checklist updates, replies.
3. **Nimbus side** (`backend/remote/voice.ts`):
   - Mints the ephemeral token with the system prompt and tools for the session.
   - Tools the voice model may call, all through `RemoteCore.handle` (so the same checks and audit
     as typed messages): `ask_bot(task)`, `job_status()`, `stop_job()`, `approve()` / `deny()`
     (only after the user says so out loud), `see_screen()`, `switch_bot(name)`.
   - Streams the `progress` events from the live work view to the phone so the voice can say
     "flights found, comparing hotels now".
4. **Telegram**: a **Voice** button (web_app keyboard button) in the paired chat. Voice notes sent
   the old way are transcribed by the same key (one-shot Gemini audio call) and handled as text.

## Safety

- The voice model can only do what a typed phone message can (the RemoteAction list). No new powers.
- Approve/Deny by voice needs an explicit spoken yes for the step it read out; the step text is
  shown on screen too.
- Audit log records `voice` as the source, never audio or text.
- No key: the Voice button is not shown. Key revoked or quota used up: a plain message, typing
  still works.

## Order of work (each step shippable, with tests)

1. Settings field for the key, Connect check, constants, config (0600). Voice notes on Telegram
   transcribed (one-shot) and run as text. Smallest useful piece.
2. Worker: Mini App page + Durable Object relay + initData check. Local dev server for tests.
3. Nimbus relay client and the tool bridge to `RemoteCore`.
4. Mini App voice screen: audio in/out, barge-in, captions, mascot orb, checklist.
5. Reconnect before the session cap, and a long real test on a phone.

Sources: xAI speech-to-speech and voice agent docs (docs.x.ai), Gemini Live API docs
(ai.google.dev, firebase.google.com/docs/ai-logic/live-api).
