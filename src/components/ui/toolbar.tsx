"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export interface FilterSpec {
  key: string;
  label: string; // e.g. "teams" -> placeholder "All teams"
  options: string[];
}

/**
 * Filter toolbar matching the Vulnera v3 mockup: a row of "All …" selects
 * plus a reset and a right-aligned snapshot note. Controlled via `values`.
 */
export function Toolbar({
  filters,
  values,
  onChange,
  onReset,
  note,
}: {
  filters: FilterSpec[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  onReset: () => void;
  note?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 mb-4">
      {filters.map((f) => (
        <Select
          key={f.key}
          value={values[f.key] ?? "all"}
          onValueChange={(v) => onChange(f.key, v ?? "all")}
        >
          <SelectTrigger className="h-9 min-w-[130px] text-xs border-slate-200 bg-white">
            <SelectValue placeholder={`All ${f.label}`} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All {f.label}</SelectItem>
            {f.options.map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ))}
      <button
        onClick={onReset}
        className="h-9 px-3 rounded-lg text-xs font-medium border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
      >
        Reset filters
      </button>
      <span className="flex-1" />
      {note && <span className="text-[11px] text-slate-400">{note}</span>}
    </div>
  );
}
