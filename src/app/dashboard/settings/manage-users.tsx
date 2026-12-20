"use client";

import { formatWibDate } from "@/lib/timezone";
import { useEffect, useMemo, useState } from "react";
import {
  useUsers,
  useApplications,
  useRoles,
  useDirectoryUsers,
  createUser,
  updateUserRole,
  setUserActive,
  setUserApps,
  deleteUser,
} from "@/lib/api";
import { accessOptions, accessLabel } from "@/lib/project-scope";
import { useConfirm } from "@/components/ui/confirm-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus, Trash2, UserSearch, Search } from "lucide-react";

// ── Local helpers (kept in sync with the rest of the dashboard) ──
const ROLE_DISPLAY: Record<string, string> = {
  admin: "Admin",
  security_engineer: "Security Engineer",
  developer: "Developer",
  viewer: "Viewer",
};

function toDisplayRole(role: string): string {
  const key = role.toLowerCase().replace(/\s+/g, "_");
  if (ROLE_DISPLAY[key]) return ROLE_DISPLAY[key];
  return key
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

const roleColors: Record<string, string> = {
  Admin: "bg-red-100 text-red-700 border-red-200",
  "Security Engineer": "bg-purple-100 text-purple-700 border-purple-200",
  Developer: "bg-blue-100 text-blue-700 border-blue-200",
  Viewer: "bg-gray-100 text-gray-600 border-gray-200",
};

interface UserRow {
  id: string;
  name: string;
  username: string;
  email: string;
  role: string;
  authType: string;
  allowedApps: string[] | null;
  lastLogin: string;
  status: "active" | "inactive";
}

type AccessModeT = "none" | "all" | "specific";

function AppAccessSelector({
  mode,
  apps,
  availableApps,
  onMode,
  onToggleApp,
}: {
  mode: AccessModeT;
  apps: string[];
  availableApps: string[];
  onMode: (m: AccessModeT) => void;
  onToggleApp: (app: string) => void;
}) {
  const modes: { key: AccessModeT; label: string }[] = [
    { key: "none", label: "No access" },
    { key: "all", label: "All apps" },
    { key: "specific", label: "Specific" },
  ];
  return (
    <div className="space-y-1.5">
      <Label className="text-sm font-medium text-slate-600">Project / application access</Label>
      <p className="text-xs text-slate-500">{"Project grants include future services. The Admin role always has unrestricted access."}</p>
      <div className="flex gap-1 bg-slate-100 p-1 rounded-lg w-fit">
        {modes.map((m) => (
          <button
            key={m.key}
            type="button"
            onClick={() => onMode(m.key)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
              mode === m.key ? "bg-white text-slate-800 shadow-sm" : "text-slate-500 hover:text-slate-700"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
      {mode === "specific" && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {availableApps.length === 0 && (
            <span className="text-xs text-slate-400">No applications yet.</span>
          )}
          {[...new Set([...availableApps,...apps])].map((app) => {
            const on = apps.includes(app);
            return (
              <button
                key={app}
                type="button"
                onClick={() => onToggleApp(app)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                  on
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white text-slate-600 border-slate-200 hover:border-blue-300"
                }`}
              >
                {accessLabel(app)}
              </button>
            );
          })}
        </div>
      )}
      {mode === "none" && (
        <p className="text-xs text-slate-400">User won&apos;t see any application until granted.</p>
      )}
      {mode === "all" && (
        <p className="text-xs text-slate-400">User can see every application. Admin always has unrestricted access.</p>
      )}
    </div>
  );
}

export function ManageUsersSection() {
  const { users, reload: reloadUsers } = useUsers();
  const { applications } = useApplications();
  const { roles: apiRoles } = useRoles();
  const { confirm: askConfirmation, ConfirmModal } = useConfirm();

  const [userQuery, setUserQuery] = useState("");

  const roleOptions = useMemo(
    () => apiRoles.map((r) => ({ value: r.name, label: toDisplayRole(r.name) })),
    [apiRoles],
  );
  const availableApps = useMemo(() => accessOptions(applications.map((a) => a.name)), [applications]);

  const rows: UserRow[] = useMemo(
    () =>
      users.map((u) => ({
        id: u.id,
        name: u.display_name || u.username,
        username: u.username,
        email: u.email ?? "",
        role: toDisplayRole(u.role),
        authType: u.auth_type,
        allowedApps: u.allowed_apps,
        lastLogin: u.last_login || "",
        status: u.is_active ? "active" : "inactive",
      })),
    [users],
  );

  // Add-user dialog
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [newUser, setNewUser] = useState({
    username: "",
    display_name: "",
    email: "",
    password: "",
    role: "viewer",
  });
  const [savingUser, setSavingUser] = useState(false);
  const [userError, setUserError] = useState("");
  const [newUserAccess, setNewUserAccess] = useState<AccessModeT>("none");
  const [newUserApps, setNewUserApps] = useState<string[]>([]);

  function accessToAllowedApps(mode: AccessModeT, apps: string[]): string[] | null {
    if (mode === "all") return null;
    if (mode === "specific") return apps;
    return [];
  }

  async function handleCreateUser() {
    if (newUser.username.length < 3 || newUser.password.length < 8) {
      setUserError("Username min 3 chars, password min 8 chars.");
      return;
    }
    const ok = await askConfirmation({
      title: "Create user?",
      message: `A new ${toDisplayRole(newUser.role)} account "${newUser.username.trim()}" will be created.`,
      confirmLabel: "Create user",
      destructive: false,
    });
    if (!ok) return;
    setSavingUser(true);
    setUserError("");
    try {
      await createUser({
        username: newUser.username.trim(),
        password: newUser.password,
        email: newUser.email.trim() || undefined,
        display_name: newUser.display_name.trim() || undefined,
        role: newUser.role,
        allowed_apps: accessToAllowedApps(newUserAccess, newUserApps),
      });
      setAddUserOpen(false);
      setNewUser({ username: "", display_name: "", email: "", password: "", role: "viewer" });
      setNewUserAccess("none");
      setNewUserApps([]);
      reloadUsers();
    } catch (e) {
      setUserError(e instanceof Error ? e.message : "Failed to create user");
    } finally {
      setSavingUser(false);
    }
  }

  // Manage-user dialog
  const [manageUser, setManageUser] = useState<UserRow | null>(null);
  const [manageAccess, setManageAccess] = useState<AccessModeT>("none");
  const [manageApps, setManageApps] = useState<string[]>([]);

  useEffect(() => {
    if (!manageUser) return;
    if (manageUser.allowedApps === null) {
      setManageAccess("all");
      setManageApps([]);
    } else if (manageUser.allowedApps.length === 0) {
      setManageAccess("none");
      setManageApps([]);
    } else {
      setManageAccess("specific");
      setManageApps(manageUser.allowedApps);
    }
  }, [manageUser]);

  async function handleChangeRole(userId: string, role: string) {
    const ok = await askConfirmation({
      title: "Change role?",
      message: `This account's role will be set to ${toDisplayRole(role)}.`,
      confirmLabel: "Change role",
      destructive: false,
    });
    if (!ok) return;
    await updateUserRole(userId, role);
    setManageUser((prev) => (prev && prev.id === userId ? { ...prev, role: toDisplayRole(role) } : prev));
    reloadUsers();
  }

  async function handleToggleActive(userId: string, active: boolean) {
    const ok = await askConfirmation({
      title: active ? "Enable account?" : "Disable account?",
      message: active
        ? "The user will be able to sign in again."
        : "The user will be signed out and blocked from signing in.",
      confirmLabel: active ? "Enable account" : "Disable account",
      destructive: !active,
    });
    if (!ok) return;
    await setUserActive(userId, active);
    setManageUser(null);
    reloadUsers();
  }

  async function handleDeleteUser(userId: string) {
    const name = manageUser?.name ?? "this user";
    const ok = await askConfirmation({
      title: "Delete user?",
      message: `"${name}" will be permanently removed. This cannot be undone.`,
      confirmLabel: "Delete user",
    });
    if (!ok) return;
    await deleteUser(userId);
    setManageUser(null);
    reloadUsers();
  }

  async function handleSaveManageApps() {
    if (!manageUser) return;
    const ok = await askConfirmation({
      title: "Save access changes?",
      message: `Application access for "${manageUser.name}" will be updated.`,
      confirmLabel: "Save access",
      destructive: false,
    });
    if (!ok) return;
    await setUserApps(manageUser.id, accessToAllowedApps(manageAccess, manageApps));
    setManageUser(null);
    reloadUsers();
  }

  const filteredRows = rows.filter((u) =>
    [u.name, u.username, u.email].join(" ").toLowerCase().includes(userQuery.toLowerCase()),
  );

  return (
    <>
      <div className="flex flex-wrap gap-3 items-center justify-between mb-4">
        <p className="text-sm text-slate-500">
          {rows.length} dashboard account{rows.length !== 1 ? "s" : ""}
        </p>
        <div className="flex items-center gap-2">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              aria-label="Search accounts"
              placeholder="Search name, username or email"
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              className="w-full bg-white pl-9"
            />
          </div>
          <button
            onClick={() => setAddUserOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Add User
          </button>
        </div>
      </div>

      <Card className="border-0 shadow-sm">
        <CardContent className="p-0">
          {rows.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-400">No users yet.</p>
          ) : (
            <div className="overflow-x-auto"><table className="v31-table"><thead><tr>{['Account','Username / email','Source','Role','Status','Last login','Access','Action'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{filteredRows.map(user=><tr key={user.id}><td className="font-medium">{user.name}</td><td>{user.username}<div className="text-xs text-muted-foreground">{user.email||'—'}</div></td><td>{user.authType==='ldap'?'LDAP':'Local'}</td><td><Badge variant="outline" className={roleColors[user.role]||''}>{user.role}</Badge></td><td className={user.status==='active'?'text-emerald-700':'text-slate-500'}>{user.status}</td><td>{user.lastLogin?formatWibDate(user.lastLogin):'Never'}</td><td>{user.allowedApps===null?'All applications':user.allowedApps.length?user.allowedApps.map(accessLabel).join(', '):'No access'}</td><td><button className="v3-filter !min-w-0" onClick={()=>setManageUser(user)}>Manage</button></td></tr>)}</tbody></table></div>
          )}
        </CardContent>
      </Card>

      {/* Add User dialog */}
      <Dialog open={addUserOpen} onOpenChange={setAddUserOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-slate-800">
              Add Local User
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 mt-2">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-600">Username</Label>
              <Input
                value={newUser.username}
                onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                placeholder="jane.doe"
                className="border-slate-200"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-sm font-medium text-slate-600">Display name</Label>
                <Input
                  value={newUser.display_name}
                  onChange={(e) => setNewUser({ ...newUser, display_name: e.target.value })}
                  placeholder="Jane Doe"
                  className="border-slate-200"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm font-medium text-slate-600">Role</Label>
                <Select value={newUser.role} onValueChange={(v) => setNewUser({ ...newUser, role: v ?? "viewer" })}>
                  <SelectTrigger className="border-slate-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roleOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-600">Email (optional)</Label>
              <Input
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                placeholder="jane.doe@maybank.com"
                className="border-slate-200"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-slate-600">Password</Label>
              <Input
                type="password"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                placeholder="Min 8 characters"
                className="border-slate-200"
              />
            </div>
            <AppAccessSelector
              mode={newUserAccess}
              apps={newUserApps}
              availableApps={availableApps}
              onMode={setNewUserAccess}
              onToggleApp={(app) =>
                setNewUserApps((prev) =>
                  prev.includes(app) ? prev.filter((a) => a !== app) : [...prev, app],
                )
              }
            />
            {userError && (
              <div className="p-2.5 bg-red-50 border border-red-100 rounded-lg text-sm text-red-600">
                {userError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setAddUserOpen(false)}
                className="px-4 py-2 text-slate-600 hover:bg-slate-100 text-sm font-medium rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateUser}
                disabled={savingUser}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
              >
                {savingUser ? "Creating..." : "Create User"}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Manage User dialog */}
      <Dialog open={!!manageUser} onOpenChange={(o) => !o && setManageUser(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-slate-800">
              {manageUser?.name}
            </DialogTitle>
          </DialogHeader>
          {manageUser && (
            <div className="space-y-4 mt-2">
              <p className="text-xs text-slate-400">
                {manageUser.username}
                {manageUser.email ? ` · ${manageUser.email}` : ""}
              </p>
              <div className="space-y-1.5">
                <Label className="text-sm font-medium text-slate-600">Role</Label>
                <Select
                  value={roleOptions.find((o) => o.label === manageUser.role)?.value ?? "viewer"}
                  onValueChange={(v) => {
                    if (v) handleChangeRole(manageUser.id, v);
                  }}
                >
                  <SelectTrigger className="border-slate-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {roleOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-3">
                <AppAccessSelector
                  mode={manageAccess}
                  apps={manageApps}
                  availableApps={availableApps}
                  onMode={setManageAccess}
                  onToggleApp={(app) =>
                    setManageApps((prev) =>
                      prev.includes(app) ? prev.filter((a) => a !== app) : [...prev, app],
                    )
                  }
                />
                <div className="flex justify-end">
                  <button
                    onClick={handleSaveManageApps}
                    className="px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    Save access
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                <button
                  onClick={() =>
                    handleToggleActive(manageUser.id, manageUser.status !== "active")
                  }
                  className="px-3 py-2 text-sm font-medium rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
                >
                  {manageUser.status === "active" ? "Disable account" : "Enable account"}
                </button>
                <button
                  onClick={() => handleDeleteUser(manageUser.id)}
                  className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete user
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {ConfirmModal}
    </>
  );
}

/**
 * Read-only view of the accounts the directory (LDAP/AD) resolves for sign-in.
 * Kept separate from local account management so the two never get mixed up.
 */
export function DirectoryUsersSection() {
  const { configured, users: dirUsers, loading } = useDirectoryUsers();
  const [query, setQuery] = useState("");

  const filtered = dirUsers.filter((u) =>
    [u.display_name, u.username, u.email].join(" ").toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <Card className="border-0 shadow-sm">
      <CardHeader className="px-6 pt-5 pb-3">
        <CardTitle className="text-sm font-semibold text-slate-700 flex items-center gap-2">
          <UserSearch className="h-4 w-4 text-slate-500" />
          Directory Users
        </CardTitle>
        <p className="text-xs text-slate-500 mt-1">
          Accounts the directory resolves for sign-in. Roles are assigned automatically from the
          group mappings below; dashboard accounts are created on the user&apos;s first sign-in.
        </p>
      </CardHeader>
      <CardContent className="p-0">
        {!configured ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm text-slate-500">Not connected to a directory yet.</p>
            <p className="text-xs text-slate-400 mt-1">
              Configure and save the connection under LDAP / AD, then the users allowed to sign in
              appear here automatically.
            </p>
          </div>
        ) : loading ? (
          <p className="px-6 py-10 text-center text-sm text-slate-400">
            Reading users from the directory…
          </p>
        ) : dirUsers.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-slate-400">
            No matching directory users. Check the User Search Filter in LDAP settings.
          </p>
        ) : (
          <>
            <div className="px-6 py-3 border-b border-slate-100">
              <div className="relative w-full sm:w-80">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <Input
                  aria-label="Search directory users"
                  placeholder="Search directory users"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full bg-white pl-9"
                />
              </div>
            </div>
            <div className="overflow-x-auto"><table className="v31-table"><thead><tr>{['Directory account','Username / email','Source','Resolved role','AD groups'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{filtered.map(u=><tr key={u.dn||u.username}><td className="font-medium">{u.display_name||u.username}</td><td>{u.username}<div className="text-xs text-muted-foreground">{u.email||'—'}</div></td><td>LDAP</td><td><Badge variant="outline" className={roleColors[toDisplayRole(u.resolved_role)]||''}>{toDisplayRole(u.resolved_role)}</Badge></td><td>{u.groups_count}</td></tr>)}</tbody></table></div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
