import { Sidebar } from "@/components/layout/sidebar";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#f4f6fa]">
      <Sidebar />
      <div className="pl-64">
        <main>{children}</main>
      </div>
    </div>
  );
}
