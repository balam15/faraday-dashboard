import type { SeverityCount } from "@/lib/mock-data";

const SEV: { key: keyof SeverityCount; label: string; color: string }[] = [
  { key: "critical", label: "Critical", color: "#d83f50" },
  { key: "high", label: "High", color: "#ed8b40" },
  { key: "medium", label: "Medium", color: "#e6b33d" },
  { key: "low", label: "Low", color: "#4b78dc" },
];

/** Horizontal active-severity distribution bars, matching the v3 mockup. */
export function SeverityBars({ counts }: { counts: SeverityCount }) {
  const max = Math.max(1, counts.critical, counts.high, counts.medium, counts.low);
  return (
    <div className="space-y-3 pt-1">
      {SEV.map((s) => (
        <div key={s.key} className="flex items-center gap-3 text-xs">
          <span className="w-16 text-slate-600">{s.label}</span>
          <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full"
              style={{ width: `${(counts[s.key] / max) * 100}%`, background: s.color }}
            />
          </div>
          <span className="w-6 text-right font-semibold text-slate-700 tabular-nums">
            {counts[s.key]}
          </span>
        </div>
      ))}
    </div>
  );
}
