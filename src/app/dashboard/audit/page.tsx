"use client";

import { formatWib } from "@/lib/timezone";
import { useActivity, type ActivityItem } from "@/lib/api";
import { Header } from "@/components/layout/header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  UploadCloud,
  UserCog,
  ShieldCheck,
  AppWindow,
  Activity as ActivityIcon,
} from "lucide-react";

function iconFor(kind: string) {
  switch (kind) {
    case "import": return UploadCloud;
    case "user": return UserCog;
    case "role": return ShieldCheck;
    case "gate": return ShieldCheck;
    case "application": return AppWindow;
    default: return ActivityIcon;
  }
}

export default function AuditTrailPage() {
  const { activity } = useActivity();

  return (
    <div>
      <Header
        title="Audit Trail"
        subtitle="Chronological record of workspace activity"
      />
      <div className="p-6">
        <Card className="border-0 shadow-sm">
          <CardHeader className="px-5 pt-5 pb-3">
            <CardTitle className="text-sm font-semibold text-slate-700">
              {activity.length} event{activity.length === 1 ? "" : "s"}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {activity.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-sm">
                No activity recorded yet.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {activity.map((a: ActivityItem) => {
                  const Icon = iconFor(a.kind);
                  return (
                    <li key={a.id} className="px-5 py-3.5 flex items-start gap-3 hover:bg-slate-50/70">
                      <div className="mt-0.5 p-1.5 rounded-lg bg-slate-100 flex-shrink-0">
                        <Icon className="h-4 w-4 text-slate-500" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-slate-700 leading-snug">{a.message}</p>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {a.actor ? `${a.actor} · ` : ""}
                          <span className="capitalize">{a.kind}</span>
                          {" · "}
                          {formatWib(a.created_at)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
