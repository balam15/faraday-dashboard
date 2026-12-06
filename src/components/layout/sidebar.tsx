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
  Pin,
  PinOff,
  Menu,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { useConfirm } from "@/components/ui/confirm-dialog";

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

export function Sidebar({ docked, onToggleDock }: { docked: boolean; onToggleDock: () => void }) {
  const [hovered, setHovered] = useState(false);
  const pathname = usePathname();
  const { confirm, ConfirmModal } = useConfirm();
  const [mobileOpen,setMobileOpen] = useState(false);
  const expanded = docked || hovered || mobileOpen;
  const [user, setUser] = useState<{
    username: string;
    display_name?: string;
    role: string;
    permissions?: string[];
    allowed_apps?: string[] | null;
  } | null>(null);

  useEffect(() => {
    fetch("/api/auth/me", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then(setUser)
      .catch(() => {});
  }, []);

  // Administration group is only for users who can manage settings.
  const canAdminister = !!user?.permissions?.includes("manage_settings") && (user.role === "admin" || user.allowed_apps === null);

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
    <div onMouseEnter={()=>setHovered(true)} onMouseLeave={()=>setHovered(false)} className={cn(expanded?"w-[244px]":"w-[64px]", "flex flex-col bg-[#111c2e] text-slate-100 h-dvh fixed left-0 top-0 z-[35] transition-transform lg:translate-x-0",mobileOpen?"translate-x-0":"-translate-x-full")}>
      <div className="flex flex-col gap-2 px-3 py-3 border-b border-white/10">
        <div className="flex items-center gap-2.5"><span className="grid shrink-0 place-items-center rounded-[10px] h-9 w-9 bg-[#f7cf4c] text-[#152238] font-black text-xl">V</span>{expanded && <div><p className="font-bold text-white text-lg tracking-[.12em] leading-tight">VULNERA</p><p className="text-[9px] text-slate-400 tracking-wide">APPLICATION SECURITY</p></div>}</div>
        <button type="button" title={docked?"Undock navigation":"Dock navigation"} aria-label={docked?"Undock navigation":"Dock navigation"} aria-pressed={docked} onClick={()=>{onToggleDock();setHovered(false);}} className="hidden lg:flex items-center justify-center gap-2 rounded p-2 hover:bg-[#20314b] text-slate-300">{docked?<PinOff className="h-4 w-4"/>:<Pin className="h-4 w-4"/>}{expanded && <span className="text-xs">{docked?"Undock":"Dock"}</span>}</button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-2 overflow-y-auto">
        {navGroups
          .filter((g) => !g.adminOnly || canAdminister)
          .map((group) => (
            <div key={group.label} className="pb-1">
              {expanded && <p className="px-3 pb-1 pt-2 text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                {group.label}
              </p>}
              {group.items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={()=>{setMobileOpen(false);setHovered(false);}}
                  title={item.title}
                  aria-label={item.title}
                  aria-current={isActive(item.href)?"page":undefined}
                  className={cn(
                    "flex items-center gap-3 py-1.5 rounded-lg text-[13px] font-medium transition-all duration-150 my-0.5",
                    expanded ? "px-3" : "justify-center px-0",
                    isActive(item.href)
                      ? "bg-[#294fc4] text-white shadow-sm"
                      : "text-slate-400 hover:text-white hover:bg-[#20314b]"
                  )}
                >
                  <item.icon className="h-4 w-4 flex-shrink-0" />
                  {expanded && <span className="flex-1">{item.title}</span>}
                  {expanded && isActive(item.href) && (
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
          onClick={async () => {
            if (await confirm({
              title: "Sign out?",
              message: "You'll need to sign in again to access the dashboard.",
              confirmLabel: "Sign out",
              cancelLabel: "Cancel",
              destructive: false,
            })) logout();
          }}
          className={cn("w-full flex items-center gap-3 py-2.5 rounded-lg hover:bg-[#20314b] transition-colors cursor-pointer group text-left", expanded ? "px-3" : "justify-center px-0")}
          title="Sign out"
        >
          <Avatar className="h-8 w-8">
            <AvatarFallback className="bg-[#294fc4] text-white text-xs font-semibold">
              {initials}
            </AvatarFallback>
          </Avatar>
          {expanded && <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-white truncate">
              {displayName || " "}
            </p>
            <p className="text-xs text-slate-400 truncate">{roleLabel}</p>
          </div>}
          {expanded && <LogOut className="h-4 w-4 text-slate-500 group-hover:text-slate-300 transition-colors flex-shrink-0" />}
        </button>
      </div>
    </div>
    {ConfirmModal}
    </>
  );
}
