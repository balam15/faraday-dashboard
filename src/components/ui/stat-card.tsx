import { Card, CardContent } from "./card";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

type Accent = "slate" | "red" | "orange" | "green" | "blue" | "yellow";

const ACCENT: Record<Accent, { num: string; chip: string }> = {
  slate: { num: "text-slate-800", chip: "bg-slate-100 text-slate-600" },
  red: { num: "text-red-600", chip: "bg-red-50 text-red-600" },
  orange: { num: "text-orange-600", chip: "bg-orange-50 text-orange-600" },
  green: { num: "text-green-600", chip: "bg-green-50 text-green-600" },
  blue: { num: "text-blue-600", chip: "bg-blue-50 text-blue-600" },
  yellow: { num: "text-yellow-600", chip: "bg-yellow-50 text-yellow-600" },
};

export function StatCard({
  label,
  value,
  note,
  icon: Icon,
  accent = "slate",
}: {
  label: string;
  value: React.ReactNode;
  note?: string;
  icon?: LucideIcon;
  accent?: Accent;
}) {
  const a = ACCENT[accent];
  return (
    <Card className="border-0 shadow-sm">
      <CardContent className="p-5">
        <div className="flex items-start justify-between">
          <div className="min-w-0">
            <p className="text-sm text-slate-500 font-medium">{label}</p>
            <p className={cn("text-3xl font-bold mt-1 tabular-nums", a.num)}>
              {value}
            </p>
            {note && <p className="text-xs text-slate-400 mt-1">{note}</p>}
          </div>
          {Icon && (
            <div className={cn("p-2.5 rounded-xl flex-shrink-0", a.chip)}>
              <Icon className="h-5 w-5" />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
