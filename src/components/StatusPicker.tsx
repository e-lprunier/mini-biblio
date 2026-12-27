"use client";

import { STATUSES, type Status } from "@/lib/types";

export function StatusPicker({ value, onChange }: { value: Status; onChange: (s: Status) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {STATUSES.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onChange(s.id)}
          className={`hit rounded-full px-3.5 py-1.5 text-[0.95rem] transition-colors ${
            value === s.id
              ? "bg-leather text-parchment shadow-[inset_0_1px_0_rgba(255,255,255,.15)] ring-1 ring-brass/50"
              : "border border-brass/25 text-parchment-dim hover:border-brass/50"
          }`}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}
