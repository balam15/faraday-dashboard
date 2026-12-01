"use client";

import { Header } from "@/components/layout/header";
import { ManageUsersSection } from "@/app/dashboard/settings/manage-users";

export default function UsersPage() {
  return (
    <div>
      <Header
        title="Users & Teams"
        subtitle="Manage accounts, roles and application access"
      />
      <div className="p-6">
        <ManageUsersSection />
      </div>
    </div>
  );
}
