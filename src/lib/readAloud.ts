/** Reads a reply aloud with the computer's own voices, one at a time. Nothing leaves the machine. */
import { useSyncExternalStore } from 'react';
import { spokenLanguage, spokenPieces, spokenText } from '../../shared/spoken-text.ts';

let reading: string | null = null;
let turn = 0;
/** Held so the browser does not drop an utterance, and its end event, half way. */
let current: SpeechSynthesisUtterance | null = null;
const listeners = new Set<() => void>();

function set(id: string | null): void {
  reading = id;
  for (const l of listeners) l();
}

export function stopReading(): void {
  turn += 1;
  current = null;
  window.speechSynthesis?.cancel();
  if (reading) set(null);
}

/** `onProblem` hears one plain sentence when nothing can be read. */
export function readAloud(id: string, markdown: string, onProblem: (text: string) => void): void {
  stopReading();
  const synth = window.speechSynthesis;
  const text = spokenText(markdown);
  const pieces = spokenPieces(text);
  if (!synth || !pieces.length) {
    onProblem(synth ? 'There is nothing to read in this reply.' : 'This computer has no voice to read with.');
    return;
  }
  const mine = turn;
  const lang = spokenLanguage(text);
  const next = (i: number) => {
    if (mine !== turn) return;
    if (i >= pieces.length) { current = null; set(null); return; }
    const u = new SpeechSynthesisUtterance(pieces[i]);
    const voice = lang && synth.getVoices().find((v) => v.lang.toLowerCase().startsWith(lang));
    if (voice) u.voice = voice;
    if (lang) u.lang = voice ? voice.lang : lang;
    u.onend = () => next(i + 1);
    u.onerror = () => {
      if (mine !== turn) return;
      stopReading();
      onProblem('Could not read this aloud. Check the voices in your computer’s speech settings.');
    };
    current = u;
    synth.speak(u);
  };
  set(id);
  next(0);
}

/** The message being read now, if any. */
export function useReading(): string | null {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => reading);
}
