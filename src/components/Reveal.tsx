import React from 'react';
import { usePresence } from '../lib/motion';

/**
 * Opens and closes what sits under a row: the height grows on the shared spring while the content
 * fades in, and folds away before it unmounts. `className` styles the content (padding, spacing).
 */
export function Reveal({ open, className, children, ...rest }: { open: boolean; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const { mounted, closing } = usePresence(open);
  if (!mounted) return null;
  return (
    <div className="nimbus-reveal" data-state={closing ? 'closing' : 'open'} inert={closing}>
      <div>
        <div {...rest} className={className}>{children}</div>
      </div>
    </div>
  );
}
