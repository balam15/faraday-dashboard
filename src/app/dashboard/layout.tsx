import { Sidebar } from "@/components/layout/sidebar";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#f4f6fa]">
      <Sidebar />
      <div className="v3-shell lg:pl-[244px] min-w-0">
        <main>{children}</main>
      </div>
    </div>
  );
}
