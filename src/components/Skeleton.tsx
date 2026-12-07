import React from "react";

/** Quiet placeholders; the loaded panel owns its content and error states. */
export function Skeleton({
  lines = 3,
  avatar = false,
  label = "Loading…",
}: {
  lines?: number;
  avatar?: boolean;
  label?: string;
}) {
  return (
    <div role="status" aria-label={label} className="flex gap-3 p-3">
      <style>{`@keyframes nimbus-loading-placeholder-shimmer{to{background-position:-200% 0}}.nimbus-loading-placeholder{background:linear-gradient(90deg,var(--bg-hover,rgba(128,128,128,.12)) 25%,rgba(128,128,128,.22) 50%,var(--bg-hover,rgba(128,128,128,.12)) 75%);background-size:200% 100%;animation:nimbus-loading-placeholder-shimmer 1.8s linear infinite}@media(prefers-reduced-motion:reduce){.nimbus-loading-placeholder{animation:none}}`}</style>
      {avatar && (
        <span
          aria-hidden
          className="nimbus-loading-placeholder h-9 w-9 shrink-0 rounded-full"
        />
      )}
      <div aria-hidden className="flex-1 space-y-2 py-1">
        {Array.from({ length: lines }, (_, i) => (
          <div
            key={i}
            className="nimbus-loading-placeholder h-3 rounded"
            style={{ width: i === lines - 1 ? "65%" : "100%" }}
          />
        ))}
      </div>
    </div>
  );
}
