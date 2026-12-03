import { cn } from "@/lib/utils";
import { getSeverityBadgeClass, type Severity } from "@/lib/mock-data";

interface SeverityBadgeProps {
  severity: Severity;
  className?: string;
}

export function SeverityBadge({ severity, className }: SeverityBadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center px-2 py-0.5 rounded text-xs font-medium border capitalize",
        getSeverityBadgeClass(severity),
        className
      )}
    >
      {severity}
    </span>
  );
}

interface SeverityCountsProps {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info?: number;
  mitigated?: number;
  compact?: boolean;
}

export function SeverityCounts({
  critical,
  high,
  medium,
  low,
  info,
  mitigated,
  compact = false,
}: SeverityCountsProps) {
  const items = [
    { label: "C", value: critical, color: "bg-[#d83f50] text-white", title: "Critical" },
    { label: "H", value: high, color: "bg-[#ed8b40] text-white", title: "High" },
    { label: "M", value: medium, color: "bg-[#e6b33d] text-white", title: "Medium" },
    { label: "L", value: low, color: "bg-[#4b78dc] text-white", title: "Low" },
    ...(info !== undefined
      ? [{ label: "I", value: info, color: "bg-[#94a3b8] text-white", title: "Info" }]
      : []),
    ...(mitigated !== undefined
      ? [{ label: "R", value: mitigated, color: "bg-[#16866a] text-white", title: "Mitigated only" }]
      : []),
  ];

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {items.map((item) => (
        <div
          key={item.label}
          title={`${item.title}: ${item.value}`}
          className={cn(
            "flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold",
            item.color,
            item.value === 0 && "opacity-40"
          )}
        >
          {!compact && (
            <span className="font-normal opacity-80">{item.label}</span>
          )}
          <span>{item.value}</span>
        </div>
      ))}
    </div>
  );
}
