import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Database,
  FileCheck2,
  FileText,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  ShieldCheck,
  Trees,
  Users,
  Waves,
  X,
} from "lucide-react";
import {
  fetchAuditLogs,
  fetchUsers,
  updateUserAdmin,
} from "../api/client";
import BlockchainPage from "./BlockchainPage";
import CreditsPage from "./CreditsPage";
import MRVPage from "./MRVPage";
import ProjectsPage from "./ProjectsPage";
import VerificationPage from "./VerificationPage";

const ROLE_LABELS = {
  admin: "Admin",
  project_owner: "Project Owner",
  field_surveyor: "Field Surveyor",
  verifier: "Verifier",
  regulator: "Regulator",
  credit_buyer: "Credit Buyer",
};

const SCHEMA_TABLES = [
  { name: "users", kind: "Core Table", note: "User accounts, bcrypt hashes, and RBAC roles" },
  { name: "projects", kind: "Core Table", note: "Mangrove, Seagrass, and Salt Marsh registries" },
  { name: "mrv_records", kind: "Core Table", note: "Monitoring metrics and SHA-256 evidence hashes" },
  { name: "verifications", kind: "Core Table", note: "Verifier approval/rejection records and remarks" },
  { name: "credits", kind: "Core Table", note: "Verified-only carbon credits with unique MRV link" },
  { name: "credit_transactions", kind: "Supporting", note: "Immutable issuance, transfer, and retirement log" },
  { name: "audit_logs", kind: "Supporting", note: "Security and workflow traceability trail" },
];

function WorkspaceShell({ user, roles, healthState, onRefreshHealth, onLogout }) {
  const [activeTab, setActiveTab] = useState("overview");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [usersList, setUsersList] = useState([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState("");
  const [userActionStatus, setUserActionStatus] = useState("");

  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState("");

  const [rbacProbeResult, setRbacProbeResult] = useState(null);

  const isPrivileged = user.role === "admin" || user.role === "regulator";
  const isAdmin = user.role === "admin";
  const myRoleMeta = roles.find((item) => item.role === user.role);

  const loadUsers = useCallback(async () => {
    if (!isPrivileged) return;
    setUsersLoading(true);
    setUsersError("");
    try {
      const data = await fetchUsers();
      setUsersList(data);
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : "Failed to load users.");
    } finally {
      setUsersLoading(false);
    }
  }, [isPrivileged]);

  const loadAuditLogs = useCallback(async () => {
    if (!isPrivileged) return;
    setAuditLoading(true);
    setAuditError("");
    try {
      const data = await fetchAuditLogs(40);
      setAuditLogs(data);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : "Failed to load audit logs.");
    } finally {
      setAuditLoading(false);
    }
  }, [isPrivileged]);

  useEffect(() => {
    if (activeTab === "rbac" && isPrivileged) {
      loadUsers();
    }
    if (activeTab === "audit" && isPrivileged) {
      loadAuditLogs();
    }
  }, [activeTab, isPrivileged, loadUsers, loadAuditLogs]);

  async function handleRoleChange(targetUserId, newRole) {
    setUsersError("");
    setUserActionStatus("");
    try {
      const updated = await updateUserAdmin(targetUserId, { role: newRole });
      setUsersList((prev) =>
        prev.map((item) => (item.id === targetUserId ? updated : item))
      );
      setUserActionStatus(`Updated role for ${updated.email} to ${ROLE_LABELS[updated.role] || updated.role}.`);
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : "Role update failed.");
    }
  }

  async function handleToggleActive(targetUser) {
    setUsersError("");
    setUserActionStatus("");
    try {
      const updated = await updateUserAdmin(targetUser.id, {
        is_active: !targetUser.is_active,
      });
      setUsersList((prev) =>
        prev.map((item) => (item.id === targetUser.id ? updated : item))
      );
      setUserActionStatus(
        `${updated.email} is now ${updated.is_active ? "Active" : "Deactivated"}.`
      );
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : "Status update failed.");
    }
  }

  async function handleProbeRestrictedEndpoint() {
    setRbacProbeResult({ loading: true, text: "Testing GET /api/auth/users..." });
    try {
      const list = await fetchUsers();
      setRbacProbeResult({
        loading: false,
        allowed: true,
        text: `HTTP 200 OK — Returned ${list.length} user record(s) for privileged role.`,
      });
    } catch (err) {
      setRbacProbeResult({
        loading: false,
        allowed: false,
        text: `HTTP ${err?.status || 403} Blocked — ${err instanceof Error ? err.message : "Access denied"}`,
      });
    }
  }

  const navItems = [
    { id: "overview", label: "Workspace Overview", icon: LayoutDashboard },
    { id: "projects", label: "Blue Carbon Projects", icon: Trees },
    { id: "mrv", label: "MRV Monitoring", icon: FileCheck2 },
    { id: "verification", label: "Verification", icon: ClipboardCheck },
    { id: "blockchain", label: "Blockchain Registry", icon: Layers },
    { id: "credits", label: "Carbon Credits", icon: Award },
    { id: "rbac", label: isPrivileged ? "Users & RBAC" : "My Role & RBAC", icon: Users },
    ...(isPrivileged
      ? [{ id: "audit", label: "Audit Trail", icon: FileText }]
      : []),
  ];

  return (
    <div className="dashboard-layout">
      <aside className={`sidebar ${mobileNavOpen ? "open" : ""}`}>
        <div className="sidebar-brand">
          <div className="brand-icon" aria-hidden="true">
            <Waves size={20} />
          </div>
          <div>
            <div className="sidebar-title">Blue Carbon MRV</div>
            <div className="sidebar-sub">Registry Console</div>
          </div>
          <button
            type="button"
            className="mobile-close"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>

        <div className="user-badge-card">
          <div className="user-name">{user.full_name}</div>
          <div className="user-email">{user.email}</div>
          <div className="role-pill">{ROLE_LABELS[user.role] || user.role}</div>
          {user.organization && (
            <div className="user-org">{user.organization}</div>
          )}
        </div>

        <nav className="sidebar-nav" aria-label="Primary navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-link ${activeTab === item.id ? "active" : ""}`}
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-upcoming">
          <div className="upcoming-title">Build Progress</div>
          <ul>
            <li>Stage 2–5: Auth, Projects, MRV, Verify</li>
            <li>Stage 6: Solidity &amp; Credits (Active)</li>
            <li>Stage 7: Analytics &amp; Deploy</li>
          </ul>
        </div>

        <button type="button" className="btn-logout" onClick={onLogout}>
          <LogOut size={16} />
          <span>Sign Out</span>
        </button>
      </aside>

      <div className="workspace-main">
        <header className="workspace-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={20} />
            </button>
            <div>
              <h1 className="workspace-heading">
                {navItems.find((i) => i.id === activeTab)?.label || "Workspace"}
              </h1>
              <p className="workspace-subheading">
                Stage 6 Active • Hardhat Blockchain Registry &amp; Carbon Credits
              </p>
            </div>
          </div>

          <div className="topbar-right">
            <span
              className={`mini-status ${healthState.status === "online" ? "online" : "offline"}`}
            >
              <Database size={14} />
              {healthState.status === "online"
                ? `SQLite (${healthState.data?.tables?.length ?? 0} tables)`
                : "Backend Offline"}
            </span>
            <button
              type="button"
              className="btn-refresh"
              onClick={onRefreshHealth}
              disabled={healthState.status === "checking"}
            >
              <RefreshCw size={14} />
              Check API
            </button>
          </div>
        </header>

        <main className="workspace-content">
          {activeTab === "overview" && (
            <div className="content-stack">
              <section className="section-card">
                <div className="section-header">
                  <div>
                    <h2 className="section-title">
                      Signed In as {ROLE_LABELS[user.role] || user.role}
                    </h2>
                    <p className="section-subtitle">
                      {myRoleMeta?.description || "Authenticated Blue Carbon Registry account."}
                    </p>
                  </div>
                  <span className="status-badge online">
                    <ShieldCheck size={15} />
                    JWT Session Verified
                  </span>
                </div>

                {myRoleMeta?.permissions?.length > 0 && (
                  <div className="perm-grid">
                    {myRoleMeta.permissions.map((perm) => (
                      <div key={perm} className="perm-card">
                        <CheckCircle2 size={16} className="perm-icon" />
                        <span>{perm}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="section-card">
                <div className="section-header">
                  <div>
                    <h2 className="section-title">
                      SQLite + SQLAlchemy Schema Status
                    </h2>
                    <p className="section-subtitle">
                      5 core domain tables and 2 supporting ledger/audit tables initialized in SQLite.
                    </p>
                  </div>
                </div>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Table Name</th>
                        <th>Category</th>
                        <th>Purpose</th>
                        <th>Live DB Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {SCHEMA_TABLES.map((tbl) => {
                        const exists = healthState.data?.tables?.includes(tbl.name);
                        return (
                          <tr key={tbl.name}>
                            <td className="mono">{tbl.name}</td>
                            <td>
                              <span
                                className={`table-kind ${
                                  tbl.kind === "Core Table" ? "core" : "support"
                                }`}
                              >
                                {tbl.kind}
                              </span>
                            </td>
                            <td>{tbl.note}</td>
                            <td>
                              {exists ? (
                                <span className="pill-ok">Ready</span>
                              ) : (
                                <span className="pill-warn">Pending Check</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {activeTab === "projects" && <ProjectsPage user={user} />}

          {activeTab === "mrv" && <MRVPage user={user} />}

          {activeTab === "verification" && <VerificationPage user={user} />}

          {activeTab === "blockchain" && <BlockchainPage user={user} />}

          {activeTab === "credits" && <CreditsPage user={user} />}

          {activeTab === "rbac" && (
            <div className="content-stack">
              {isPrivileged ? (
                <section className="section-card">
                  <div className="section-header">
                    <div>
                      <h2 className="section-title">Registered Accounts &amp; Roles</h2>
                      <p className="section-subtitle">
                        {isAdmin
                          ? "Admin view: inspect accounts, change user roles, or deactivate access."
                          : "Regulator view: read-only compliance inspection of registered accounts."}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn-refresh"
                      onClick={loadUsers}
                      disabled={usersLoading}
                    >
                      <RefreshCw size={14} />
                      {usersLoading ? "Loading..." : "Refresh Users"}
                    </button>
                  </div>

                  {usersError && (
                    <div className="alert-error" role="alert">
                      <AlertCircle size={16} />
                      <span>{usersError}</span>
                    </div>
                  )}

                  {userActionStatus && (
                    <div className="alert-success" role="status">
                      <CheckCircle2 size={16} />
                      <span>{userActionStatus}</span>
                    </div>
                  )}

                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>ID</th>
                          <th>Name</th>
                          <th>Email</th>
                          <th>Organization</th>
                          <th>Role</th>
                          <th>Status</th>
                          {isAdmin && <th>Actions</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {usersList.map((member) => {
                          const isSelf = member.id === user.id;
                          return (
                            <tr key={member.id}>
                              <td className="mono">#{member.id}</td>
                              <td>
                                {member.full_name}
                                {isSelf && <span className="self-tag">You</span>}
                              </td>
                              <td className="mono">{member.email}</td>
                              <td>{member.organization || "—"}</td>
                              <td>
                                {isAdmin && !isSelf ? (
                                  <select
                                    aria-label={`Role for ${member.email}`}
                                    className="inline-select"
                                    value={member.role}
                                    onChange={(e) =>
                                      handleRoleChange(member.id, e.target.value)
                                    }
                                  >
                                    {roles.map((r) => (
                                      <option key={r.role} value={r.role}>
                                        {r.label}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="role-pill-sm">
                                    {ROLE_LABELS[member.role] || member.role}
                                  </span>
                                )}
                              </td>
                              <td>
                                <span
                                  className={
                                    member.is_active ? "pill-ok" : "pill-danger"
                                  }
                                >
                                  {member.is_active ? "Active" : "Inactive"}
                                </span>
                              </td>
                              {isAdmin && (
                                <td>
                                  <button
                                    type="button"
                                    className="btn-small"
                                    disabled={isSelf}
                                    onClick={() => handleToggleActive(member)}
                                  >
                                    {member.is_active ? "Deactivate" : "Activate"}
                                  </button>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                        {!usersLoading && usersList.length === 0 && (
                          <tr>
                            <td colSpan={isAdmin ? 7 : 6} className="empty-cell">
                              No user records returned.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : (
                <section className="section-card">
                  <div className="section-header">
                    <div>
                      <h2 className="section-title">Role-Based Access Enforcement</h2>
                      <p className="section-subtitle">
                        User administration endpoints are protected on the backend and restricted to Admin and Regulator roles.
                      </p>
                    </div>
                    <button
                      type="button"
                      className="btn-refresh"
                      onClick={handleProbeRestrictedEndpoint}
                    >
                      <Lock size={14} />
                      Test Admin Endpoint Access
                    </button>
                  </div>

                  {rbacProbeResult && (
                    <div
                      className={
                        rbacProbeResult.allowed ? "alert-success" : "alert-info"
                      }
                      role="status"
                    >
                      <Activity size={16} />
                      <span>{rbacProbeResult.text}</span>
                    </div>
                  )}

                  <div className="module-grid">
                    {roles.map((r) => (
                      <div
                        key={r.role}
                        className={`module-item static ${
                          r.role === user.role ? "selected" : ""
                        }`}
                      >
                        <div className="module-top">
                          <strong className="module-name">{r.label}</strong>
                          {r.role === user.role && (
                            <span className="module-state">Your Role</span>
                          )}
                        </div>
                        <p className="module-desc">{r.description}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {activeTab === "audit" && isPrivileged && (
            <section className="section-card">
              <div className="section-header">
                <div>
                  <h2 className="section-title">System Audit Log</h2>
                  <p className="section-subtitle">
                    Immutable database trail of authentication and role-management actions.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-refresh"
                  onClick={loadAuditLogs}
                  disabled={auditLoading}
                >
                  <RefreshCw size={14} />
                  {auditLoading ? "Loading..." : "Refresh Logs"}
                </button>
              </div>

              {auditError && (
                <div className="alert-error" role="alert">
                  <AlertCircle size={16} />
                  <span>{auditError}</span>
                </div>
              )}

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Time (UTC)</th>
                      <th>Action</th>
                      <th>Actor Role</th>
                      <th>Entity</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((entry) => (
                      <tr key={entry.id}>
                        <td className="mono">
                          {new Date(entry.created_at).toLocaleString()}
                        </td>
                        <td>
                          <span className="role-pill-sm">{entry.action}</span>
                        </td>
                        <td>{ROLE_LABELS[entry.actor_role] || entry.actor_role || "—"}</td>
                        <td className="mono">
                          {entry.entity_type} #{entry.entity_id || "—"}
                        </td>
                        <td>{entry.details}</td>
                      </tr>
                    ))}
                    {!auditLoading && auditLogs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="empty-cell">
                          No audit log entries recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

export default WorkspaceShell;
