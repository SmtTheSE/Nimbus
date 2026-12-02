#!/usr/bin/env node
/**
 * agbot — talk to your Antigravity Bot from the terminal (runs on your Antigravity / Google AI Pro plan).
 *
 *   agbot "summarize my unread gmail from today"      # one turn in the default thread
 *   agbot -t research "what changed in Node 24?"      # named persistent thread (keeps memory)
 *   agbot -t research                                 # interactive chat in that thread
 *   agbot --status                                    # connection, account, today's plan usage
 *   agbot --reset -t research                         # forget that thread's conversation
 */
import readline from 'node:readline';
import { AntigravityBot } from '../backend/antigravity-bot/bot.mjs';
import { getDataDir } from '../backend/store.mjs';

const args = process.argv.slice(2);
const opt = { thread: 'cli', model: undefined, name: 'Nimbus', status: false, reset: false, wait: true };
const words = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-t' || a === '--thread') opt.thread = args[++i];
  else if (a === '-m' || a === '--model') opt.model = args[++i];
  else if (a === '-n' || a === '--name') opt.name = args[++i];
  else if (a === '--status') opt.status = true;
  else if (a === '--reset') opt.reset = true;
  else if (a === '--no-wait') opt.wait = false;
  else if (a === '-h' || a === '--help') {
    console.log('usage: agbot [-t thread] [-m flash_lite|flash|pro] [-n botName] [--status|--reset|--no-wait] [prompt]');
    process.exit(0);
  } else words.push(a);
}

const bot = new AntigravityBot({ dataDir: getDataDir(), getSettings: () => ({}) });
const threadKey = `cli:${opt.thread}`;
const dim = (s) => (process.stdout.isTTY ? `\x1b[2m${s}\x1b[0m` : s);

async function turn(prompt) {
  let printed = '';
  let toolLine = false;
  const res = await bot.runTurn({
    threadKey,
    prompt,
    botName: opt.name,
    model: opt.model,
    title: opt.thread,
    onToolCall: (tc) => {
      process.stdout.write(dim(`  · ${tc.name}\n`));
      toolLine = true;
    },
    onText: (text) => {
      if (!text.startsWith(printed)) {
        if (printed || toolLine) process.stdout.write('\n');
        printed = '';
      }
      process.stdout.write(text.slice(printed.length));
      printed = text;
      toolLine = false;
    },
  });
  if (res.text !== printed) process.stdout.write((printed ? '\n' : '') + res.text);
  const tk = res.tokens;
  process.stdout.write(
    '\n' + dim(`[${res.reused ? 'same' : 'new'} conversation ${res.conversationId.slice(0, 8)} · ${res.model || opt.model || 'flash'} · ${tk.input} in / ${tk.output} out tokens]`) + '\n'
  );
  if (res.pending) {
    if (!opt.wait) return;
    process.stdout.write(dim('  …still working in the background, waiting for it to land (Ctrl+C to leave it running)\n'));
    bot.startInbox();
    await new Promise((resolve) => {
      bot.once('work-landed', (ev) => {
        if (ev.threadKey === threadKey) process.stdout.write(`\n${ev.text}\n`);
        resolve();
      });
    });
  }
}

try {
  if (opt.status) {
    console.log(JSON.stringify(await bot.status(), null, 2));
  } else if (opt.reset) {
    await bot.resetThread(threadKey);
    console.log(`Thread "${opt.thread}" reset.`);
  } else if (words.length) {
    await turn(words.join(' '));
  } else {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const ask = () =>
      rl.question('\nyou › ', async (line) => {
        if (!line.trim() || line.trim() === '/exit') return rl.close();
        try {
          await turn(line.trim());
        } catch (err) {
          console.error(err.kind ? err.message : `error: ${err.message}`);
        }
        ask();
      });
    ask();
    await new Promise((r) => rl.on('close', r));
  }
} catch (err) {
  console.error(err.kind ? `${err.message}${process.env.AGBOT_DEBUG && err.detail ? `\n  (${err.detail})` : ''}` : `agbot: ${err.message}`);
  process.exitCode = 1;
} finally {
  bot.stopAll();
  await bot.flush().catch(() => {});
}
