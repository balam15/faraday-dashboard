"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { logout } from "@/lib/api";
import {
  LayoutDashboard,
  AppWindow,
  Bug,
  LineChart,
  Wrench,
  ShieldCheck,
  FileWarning,
  History,
  Timer,
  FileText,
  ScrollText,
  Users,
  Blocks,
  Settings,
  LogOut,
  ChevronRight,
  Menu,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { MaybankLogo } from "@/components/ui/maybank-logo";

interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
}

interface NavGroup {
  label: string;
  items: NavItem[];
  adminOnly?: boolean;
}

// Menu structure mirrors the Vulnera v3 workspace layout.
const navGroups: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { title: "Applications", href: "/dashboard/applications", icon: AppWindow },
      { title: "Findings", href: "/dashboard/findings", icon: Bug },
      { title: "Analytics", href: "/dashboard/analytics", icon: LineChart },
    ],
  },
  {
    label: "Vulnerability Management",
    items: [
      { title: "Remediation", href: "/dashboard/remediation", icon: Wrench },
      { title: "Security Gates", href: "/dashboard/gates", icon: ShieldCheck },
      { title: "Risk Acceptance", href: "/dashboard/risk-acceptance", icon: FileWarning },
      { title: "Scan History", href: "/dashboard/scans", icon: History },
    ],
  },
  {
    label: "Reporting & Governance",
    items: [
      { title: "SLA Compliance", href: "/dashboard/sla", icon: Timer },
      { title: "Reports", href: "/dashboard/reports", icon: FileText },
      { title: "Audit Trail", href: "/dashboard/audit", icon: ScrollText },
    ],
  },
  {
    label: "Administration",
    adminOnly: true,
    items: [
      { title: "Users & Teams", href: "/dashboard/users", icon: Users },
      { title: "Integrations", href: "/dashboard/integrations", icon: Blocks },
      { title: "Settings", href: "/dashboard/settings", icon: Settings },
    ],
  },
];

const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  security_engineer: "Security Engineer",
  developer: "Developer",
  viewer: "Viewer",
};

export function Sidebar() {
  const pathname = usePathname();
  const [mobileOpen,setMobileOpen] = useState(false);
  const [user, setUser] = useState<{
    username: string;
    display_name?: string;
    role: string;
    permissions?: string[];
  } | null>(null);

  useEffect(() => {
    fetch("/api/auth/me", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then(setUser)
      .catch(() => {});
  }, []);

  // Administration group is only for users who can manage settings.
  const canAdminister = !!user?.permissions?.includes("manage_settings");

  const displayName = user?.display_name || user?.username || "";
  const prettyRole = (r: string) =>
    ROLE_LABELS[r] ??
    r.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  const roleLabel = user ? prettyRole(user.role) : "";
  const initials =
    displayName
      .split(" ")
      .map((n) => n[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?";

  const isActive = (href: string) =>
    href === "/dashboard"
      ? pathname === "/dashboard"
      : pathname.startsWith(href);

  return (
    <>
    <button type="button" aria-label="Open navigation" aria-expanded={mobileOpen} className="lg:hidden fixed bottom-4 left-4 z-40 rounded-lg bg-[#111c2e] p-3 text-white shadow-lg" onClick={()=>setMobileOpen(v=>!v)}>{mobileOpen?<X className="h-5 w-5"/>:<Menu className="h-5 w-5"/>}</button>
    {mobileOpen&&<button type="button" aria-label="Close navigation" className="lg:hidden fixed inset-0 bg-black/40 z-30" onClick={()=>setMobileOpen(false)}/>}
    <div className={cn("flex flex-col w-[244px] bg-[#111c2e] text-slate-100 h-dvh fixed left-0 top-0 z-[35] transition-transform lg:translate-x-0",mobileOpen?"translate-x-0":"-translate-x-full")}>
      {/* Logo — brand unchanged */}
      <div className="flex flex-col gap-3 px-5 py-5 border-b border-white/10">
        <MaybankLogo width={150} height={41} color="#ffffff" />
        <div className="flex items-center gap-2.5"><span className="grid place-items-center rounded-[10px] h-9 w-9 bg-[#f7cf4c] text-[#152238] font-black text-xl">V</span><div><p className="font-bold text-white text-lg tracking-[.12em] leading-tight">VULNERA</p><p className="text-[9px] text-slate-400 tracking-wide">APPLICATION SECURITY</p></div></div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 overflow-y-auto">
        {navGroups
          .filter((g) => !g.adminOnly || canAdminister)
          .map((group) => (
            <div key={group.label} className="pb-1">
              <p className="px-3 pb-1.5 pt-3 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                {group.label}
              </p>
              {group.items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={()=>setMobileOpen(false)}
                  aria-current={isActive(item.href)?"page":undefined}
                  className={cn(
                    "flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-all duration-150 my-0.5",
                    isActive(item.href)
                      ? "bg-[#294fc4] text-white shadow-sm"
                      : "text-slate-400 hover:text-white hover:bg-[#20314b]"
                  )}
                >
                  <item.icon className="h-4 w-4 flex-shrink-0" />
                  <span className="flex-1">{item.title}</span>
                  {isActive(item.href) && (
                    <ChevronRight className="h-3.5 w-3.5 opacity-70" />
                  )}
                </Link>
              ))}
            </div>
          ))}
      </nav>

      <Separator className="bg-white/10" />

      {/* User */}
      <div className="px-3 py-4">
        <button
          onClick={() => logout()}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-[#20314b] transition-colors cursor-pointer group text-left"
          title="Sign out"
        >
          <Avatar className="h-8 w-8">
            <AvatarFallback className="bg-[#294fc4] text-white text-xs font-semibold">
              {initials}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-white truncate">
              {displayName || " "}
            </p>
            <p className="text-xs text-slate-400 truncate">{roleLabel}</p>
          </div>
          <LogOut className="h-4 w-4 text-slate-500 group-hover:text-slate-300 transition-colors flex-shrink-0" />
        </button>
      </div>
    </div>
    </>
  );
}
