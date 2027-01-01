import { useState } from 'react';
import { BOT_PROFILES } from '../../shared/bot-profiles.ts';
import type { MascotMood } from '../types';
import type { MascotLook } from '../mascot/looks';
import { CloudMascotAvatar } from './CloudMascotAvatar';
import { DraggableMascot } from './DraggableMascot';
import { showToast } from './Toast';

interface Starter {
  label: string;
  /** What goes in the message box. */
  prompt: string;
}

/** For bots you made yourself and the first one, which have no playbooks of their own. */
const ANY_BOT: Starter[] = [
  { label: 'What’s on my screen?', prompt: 'Take a quick look at my screen and summarize what I have open.' },
  { label: 'Summarize a file', prompt: 'Help me summarize a document on my Desktop.' },
  { label: 'Which apps are connected?', prompt: 'Which apps are connected right now?' },
];

/** Three things this bot is good at, in its own words. */
export function startersFor(templateId: string | undefined): Starter[] {
  const own = templateId && Object.hasOwn(BOT_PROFILES, templateId) ? BOT_PROFILES[templateId].playbooks : [];
  return own.length ? own.slice(0, 3).map(({ name }) => ({ label: name, prompt: name })) : ANY_BOT;
}

const greeting = (hour: number): string => (hour < 5 || hour >= 18 ? 'Good evening' : hour < 12 ? 'Good morning' : 'Good afternoon');
const PET = ['Ready whenever you are!', 'Hey there, what should we tackle?', 'Hehe, all ears!', 'Drop a file or ask me anything.'];

/** A new chat, above the message box: the bot, a hello, and what it does. Its name is already at the top. */
export function ChatIntro({ botId, botName, job, mood, accent, look }: {
  botId: string;
  botName: string;
  job?: string | null;
  mood: MascotMood;
  accent?: string;
  look?: MascotLook;
}) {
  const [dragging, setDragging] = useState(false);
  const [pets, setPets] = useState(0);
  return (
    <div key={botId} className="flex flex-col items-center pb-9 text-center">
      <div className="nimbus-enter-pop">
        <DraggableMascot
          mode="spring-back"
          maxRadius={120}
          ariaLabel={`Drag or click ${botName}`}
          onDragStart={() => setDragging(true)}
          onDragEnd={(info) => {
            setDragging(false);
            if (info.distance < 28) return;
            showToast({ text: PET[pets % PET.length] });
            setPets((n) => n + 1);
          }}
        >
          <CloudMascotAvatar mood={dragging ? 'speaking' : mood} size={132} interactive hovered={dragging} accent={accent} look={look} seed={botId} />
        </DraggableMascot>
      </div>
      <h1 className="nimbus-enter-rise mt-5 text-[32px] font-medium leading-tight tracking-[-0.03em] text-fg">{greeting(new Date().getHours())}</h1>
      <p className="nimbus-enter-rise mt-2 max-w-md text-[15px] leading-relaxed text-fg-muted" style={{ animationDelay: '50ms' }}>{job || 'What can I help with?'}</p>
    </div>
  );
}

/** Under the message box: a place to start. It only fills the box, so you can add to it before sending. */
export function ChatStarters({ botId, templateId, onPick }: { botId: string; templateId?: string; onPick: (prompt: string) => void }) {
  return (
    <div key={botId} role="group" aria-label="Ideas to start with" className="flex flex-wrap justify-center gap-1 pt-3">
      {startersFor(templateId).map((s, i) => (
        <button
          key={s.label}
          type="button"
          onClick={() => onPick(s.prompt)}
          style={{ animationDelay: `${100 + i * 40}ms` }}
          className="nimbus-enter-rise cursor-pointer rounded-full px-3.5 py-2 text-[14px] text-fg-muted transition hover:bg-hover hover:text-fg active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}
