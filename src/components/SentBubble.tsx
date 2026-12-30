import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { splitQuote } from '../../shared/quote.ts';
import { landMessage } from '../lib/sendFlight';

const TEXT: CSSProperties = { fontSize: 'var(--d-text, 15px)', lineHeight: 'var(--d-leading, 1.52)' };

/** The user's own message, with the words it is about above it. A freshly sent one flies in from the text box (src/lib/sendFlight.ts). */
export function SentBubble({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => landMessage(ref.current, text), [text]);
  const said = splitQuote(text);
  return (
    <div ref={ref} className="nimbus-density-transition nimbus-user-bubble min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]" style={TEXT}>
      {said.quote && <span className="nimbus-bubble-quote">{said.quote}</span>}
      {said.text}
    </div>
  );
}
