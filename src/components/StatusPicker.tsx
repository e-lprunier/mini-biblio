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
          aria-pressed={value === s.id}
          className={`hit rounded-full px-3.5 py-1.5 text-[0.95rem] transition-colors ${
            value === s.id
              ? "border border-brass/70 bg-brass/20 text-brass-light shadow-[inset_0_1px_0_rgba(255,255,255,.08)]" /* doré = sélectionné (le cuir rouge est réservé à la suppression) */
              : "border border-brass/25 text-parchment-dim hover:border-brass/50"
          }`}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}
