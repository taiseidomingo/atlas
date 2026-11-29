"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import styles from "./Admin.module.css";
import ConfirmDialog from "./ConfirmDialog";
import { IconClose } from "./icons";
import type { TeacherAccountRow } from "./TeacherAccounts";

/** What each role can do, as shown to the Super Admin. */
const CAPABILITIES: { label: string; superAdmin: boolean; admin: boolean; teacher: boolean }[] = [
  { label: "Claim rooms & Teacher Dashboard", superAdmin: false, admin: true, teacher: true },
  { label: "Admin Dashboard: room usage & activity logs", superAdmin: true, admin: true, teacher: false },
  { label: "Map names, nodes & room details", superAdmin: true, admin: true, teacher: false },
  { label: "Faculty schedules & departments", superAdmin: true, admin: true, teacher: false },
  { label: "View faculty accounts", superAdmin: true, admin: true, teacher: false },
  { label: "Create, edit or remove faculty accounts", superAdmin: true, admin: false, teacher: false },
  { label: "Chatbot knowledge base", superAdmin: true, admin: false, teacher: false },
  { label: "Grant or revoke Admin", superAdmin: true, admin: false, teacher: false },
];

type Pending = { account: TeacherAccountRow; role: "admin" | "teacher" } | null;

/** Super Admin only: see every faculty account's role and change it. */
export default function RoleManagement() {
  const [accounts, setAccounts] = useState<TeacherAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | "admin" | "teacher">("all");
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/teachers", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "load");
      setAccounts(data.accounts ?? []);
    } catch {
      setNotice({ kind: "error", text: "Couldn't load faculty accounts." });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter(
      (a) =>
        (roleFilter === "all" || (roleFilter === "admin") === !!a.isAdmin) &&
        (!q || [a.displayName, a.username, a.department].some((v) => v.toLowerCase().includes(q))),
    );
  }, [accounts, search, roleFilter]);

  const adminCount = accounts.filter((a) => a.isAdmin).length;

  const apply = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/teachers/${pending.account.id}/role`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: pending.role }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't change the role.");
      setNotice({
        kind: "ok",
        text:
          pending.role === "admin"
            ? `${pending.account.displayName} is now an Admin. Their Admin Dashboard appears beside their Teacher Dashboard.`
            : `${pending.account.displayName} is a Teacher again. Their room claims and teacher features are unchanged.`,
      });
      setPending(null);
      await load();
    } catch (e) {
      setNotice({ kind: "error", text: (e as Error).message });
      setPending(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={styles.statLabel}>Super Admin</span>
          <span className={styles.statValue}>1</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statLabel}>Admins</span>
          <span className={styles.statValue}>{adminCount}</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statLabel}>Teachers</span>
          <span className={styles.statValue}>{accounts.length - adminCount}</span>
        </div>
      </div>

      {notice && (
        <div
          className={`${styles.notice} ${notice.kind === "ok" ? styles.noticeOk : styles.noticeError}`}
          role={notice.kind === "error" ? "alert" : "status"}
        >
          <span style={{ flex: 1 }}>{notice.text}</span>
          <button type="button" className={styles.iconBtn} onClick={() => setNotice(null)} aria-label="Dismiss">
            <IconClose size={16} />
          </button>
        </div>
      )}

      <section className={styles.panel}>
        <div className={styles.panelHead}>
          <div>
            <h2 className={styles.panelTitle}>Account roles</h2>
            <p className={styles.panelHint}>
              Admin is added on top of a teacher account: the teacher keeps their rooms and Teacher
              Dashboard, and gains an Admin Dashboard. Changes apply immediately.
            </p>
          </div>
        </div>
        <div className={styles.filters}>
          <input
            className={styles.input}
            placeholder="Search name, username or department"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search faculty accounts"
          />
          <select
            className={styles.select}
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as typeof roleFilter)}
            aria-label="Filter by role"
          >
            <option value="all">All roles</option>
            <option value="admin">Admins</option>
            <option value="teacher">Teachers</option>
          </select>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Faculty</th>
                <th>Department</th>
                <th>Status</th>
                <th>Role</th>
                <th style={{ textAlign: "right" }}>Change role</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((a) => (
                <tr key={a.id}>
                  <td>
                    <span className={styles.cellMain}>{a.displayName}</span>
                    <span className={styles.cellSub}>@{a.username}</span>
                  </td>
                  <td>{a.department || "—"}</td>
                  <td>
                    <span className={`${styles.pill} ${a.active ? styles.pillOk : styles.pillMuted}`}>
                      {a.active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td>
                    <RolePill admin={!!a.isAdmin} />
                  </td>
                  <td>
                    <div className={styles.rowActions}>
                      {a.isAdmin ? (
                        <button
                          type="button"
                          className={styles.btnSm}
                          onClick={() => setPending({ account: a, role: "teacher" })}
                          disabled={busy}
                        >
                          Revoke Admin
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={`${styles.btnSm} ${styles.btnPromote}`}
                          onClick={() => setPending({ account: a, role: "admin" })}
                          disabled={busy || !a.active}
                          title={a.active ? undefined : "Activate this account first"}
                        >
                          Make Admin
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {loading && <div className={styles.empty}>Loading accounts…</div>}
          {!loading && visible.length === 0 && (
            <div className={styles.empty}>
              {accounts.length === 0
                ? "No faculty accounts yet. Create one under Faculty accounts."
                : "No accounts match the current filters."}
            </div>
          )}
        </div>
      </section>

      <section className={styles.panel}>
        <div className={styles.panelHead}>
          <div>
            <h2 className={styles.panelTitle}>What each role can do</h2>
            <p className={styles.panelHint}>Enforced on the server for every request, not only hidden in the interface.</p>
          </div>
        </div>
        <div className={styles.tableWrap}>
          <table className={`${styles.table} ${styles.matrix}`}>
            <thead>
              <tr>
                <th>Permission</th>
                <th>Super Admin</th>
                <th>Admin</th>
                <th>Teacher</th>
              </tr>
            </thead>
            <tbody>
              {CAPABILITIES.map((c) => (
                <tr key={c.label}>
                  <td>{c.label}</td>
                  {[c.superAdmin, c.admin, c.teacher].map((yes, i) => (
                    <td key={i} className={yes ? styles.can : styles.cannot}>
                      {yes ? "Yes" : "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {pending && (
        <ConfirmDialog
          title={pending.role === "admin" ? "Give Admin access?" : "Revoke Admin access?"}
          confirmLabel={pending.role === "admin" ? "Make Admin" : "Revoke Admin"}
          danger={pending.role === "teacher"}
          busy={busy}
          onConfirm={apply}
          onCancel={() => setPending(null)}
        >
          {pending.role === "admin" ? (
            <p style={{ margin: 0 }}>
              <strong>{pending.account.displayName}</strong> will get an Admin Dashboard next to their
              Teacher Dashboard: room usage, activity logs, map, schedules and departments, and a
              read-only view of faculty accounts. They can&apos;t create faculty accounts, manage the
              chatbot knowledge base or change anyone&apos;s role.
            </p>
          ) : (
            <p style={{ margin: 0 }}>
              <strong>{pending.account.displayName}</strong> loses access to the Admin Dashboard right
              away and returns to the Teacher Dashboard. Their account, room claims and history stay as
              they are.
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}

export function RolePill({ admin }: { admin: boolean }) {
  return (
    <span className={`${styles.pill} ${admin ? styles.pillAdmin : styles.pillInfo}`}>
      {admin ? "Admin" : "Teacher"}
    </span>
  );
}
