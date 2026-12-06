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
import { AntigravityBot } from '../backend/antigravity-bot/bot.ts';
import { formatChecklist } from '../backend/antigravity-bot/checklist.ts';
import { getDataDir } from '../backend/store.ts';

interface CliOptions {
  thread: string;
  model: string | undefined;
  mode: 'auto' | 'fast' | 'max';
  name: string;
  status: boolean;
  reset: boolean;
  wait: boolean;
}

/** A thrown value as this CLI reads it: BotError adds a user-facing `kind` and a debug `detail`. */
interface CliError {
  message: string;
  kind?: string;
  detail?: string;
}

function asCliError(err: unknown): CliError {
  if (err instanceof Error) return err as Error & CliError;
  return { message: String(err) };
}

const args = process.argv.slice(2);
const opt: CliOptions = { thread: 'cli', model: undefined, mode: 'auto', name: 'Nimbus', status: false, reset: false, wait: true };
const words: string[] = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '-t' || a === '--thread') opt.thread = args[++i];
  else if (a === '-m' || a === '--model') opt.model = args[++i];
  else if (a === '--mode') opt.mode = (args[++i] as CliOptions['mode']) || 'auto';
  else if (a === '-n' || a === '--name') opt.name = args[++i];
  else if (a === '--status') opt.status = true;
  else if (a === '--reset') opt.reset = true;
  else if (a === '--no-wait') opt.wait = false;
  else if (a === '-h' || a === '--help') {
    console.log('usage: agbot [-t thread] [-m <model id>] [--mode auto|fast|max] [-n botName] [--status|--reset|--no-wait] [prompt]');
    process.exit(0);
  } else words.push(a);
}

const bot = new AntigravityBot({ dataDir: getDataDir(), getSettings: () => ({}) });
const threadKey = `cli:${opt.thread}`;
const dim = (s: string): string => (process.stdout.isTTY ? `\x1b[2m${s}\x1b[0m` : s);

async function turn(prompt: string): Promise<void> {
  let printed = '';
  let aside = false;
  let listed = '';
  const res = await bot.runTurn({
    threadKey,
    prompt,
    botName: opt.name,
    model: opt.model,
    routing: opt.mode,
    title: opt.thread,
    onChecklist: (items) => {
      const block = formatChecklist(items);
      if (!block || block === listed) return;
      listed = block;
      if (printed) process.stdout.write('\n');
      process.stdout.write(dim(block) + '\n');
      aside = true;
    },
    onText: (text: string) => {
      if (!text.startsWith(printed)) {
        if (printed || aside) process.stdout.write('\n');
        printed = '';
      }
      process.stdout.write(text.slice(printed.length));
      printed = text;
      aside = false;
    },
  });
  if (res.text !== printed) process.stdout.write((printed ? '\n' : '') + res.text);
  const tk = res.tokens;
  process.stdout.write(
    '\n' + dim(`[${res.reused ? 'same' : 'new'} conversation ${res.conversationId.slice(0, 8)} · ${res.model}${res.routing ? ` (${res.routing.reason})` : ''} · ${tk.input} in / ${tk.output} out tokens]`) + '\n'
  );
  if (res.pending) {
    if (!opt.wait) return;
    process.stdout.write(dim('  …still working in the background, waiting for it to land (Ctrl+C to leave it running)\n'));
    bot.startInbox();
    await new Promise<void>((resolve) => {
      bot.once('work-landed', (ev: { threadKey: string; text: string }) => {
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
      rl.question('\nyou › ', async (line: string) => {
        if (!line.trim() || line.trim() === '/exit') return rl.close();
        try {
          await turn(line.trim());
        } catch (caught) {
          const err = asCliError(caught);
          console.error(err.kind ? err.message : `error: ${err.message}`);
        }
        ask();
      });
    ask();
    await new Promise<void>((r) => rl.on('close', r));
  }
} catch (caught) {
  const err = asCliError(caught);
  console.error(err.kind ? `${err.message}${process.env.AGBOT_DEBUG && err.detail ? `\n  (${err.detail})` : ''}` : `agbot: ${err.message}`);
  process.exitCode = 1;
} finally {
  await bot.stopAll();
  await bot.flush().catch(() => {});
}
