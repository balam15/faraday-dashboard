"use client";

import { useEffect, useState } from "react";
import { Sidebar } from "@/components/layout/sidebar";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [docked, setDocked] = useState(true);
  useEffect(() => {
    try { setDocked(localStorage.getItem("vulnera.sidebar.docked") !== "false"); } catch { /* storage unavailable */ }
  }, []);
  function toggleDock() {
    const next = !docked;
    setDocked(next);
    try { localStorage.setItem("vulnera.sidebar.docked", String(next)); } catch { /* storage unavailable */ }
  }
  return <div className="min-h-screen bg-[#f4f6fa]">
    <Sidebar docked={docked} onToggleDock={toggleDock} />
    <div className={`v3-shell min-w-0 transition-[padding] ${docked ? "lg:pl-[244px]" : "lg:pl-[64px]"}`}><main>{children}</main></div>
  </div>;
}
