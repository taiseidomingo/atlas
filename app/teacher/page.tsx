"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import AdminDashboard from "../components/admin/AdminDashboard";
import Icon from "../components/Icon";

/** The main map, centred on a claimed room and marked "Your room". */
function roomMapHref(roomId: string) {
  return `/navigation?place=${encodeURIComponent(roomId)}&mine=1`;
}

interface Room {
  id: string;
  name: string;
  place: string;
}

type Role = "superadmin" | "admin" | "teacher";
type Panel = "teacher" | "admin";
const PANEL_KEY = "atlas:panel";

/**
 * Promoted teachers (Admins) have two panels in one account. The switch is
 * the same in both, so it is always clear which one is open.
 */
function PanelSwitch({ panel, onChange }: { panel: Panel; onChange: (p: Panel) => void }) {
  return (
    <div className="panelSwitch" role="tablist" aria-label="Dashboard">
      <button
        type="button"
        role="tab"
        aria-selected={panel === "teacher"}
        className={panel === "teacher" ? "panelSwitchOn panelSwitchTeacher" : ""}
        onClick={() => onChange("teacher")}
      >
        <Icon name="user" size={17} /> Teacher Dashboard
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={panel === "admin"}
        className={panel === "admin" ? "panelSwitchOn panelSwitchAdmin" : ""}
        onClick={() => onChange("admin")}
      >
        <Icon name="layers" size={17} /> Admin Dashboard
      </button>
    </div>
  );
}

export default function TeacherPage() {
  const [loading, setLoading] = useState(true);
  const [teacher, setTeacher] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [panel, setPanelState] = useState<Panel>("teacher");
  // Shown when the Super Admin changes this account's role mid-session.
  const [roleNotice, setRoleNotice] = useState<string | null>(null);
  const lastRole = useRef<Role | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [claims, setClaims] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("");
  // Room claimed in this visit: the banner greets it.
  const [justClaimed, setJustClaimed] = useState<string | null>(null);

  const loadClaims = useCallback(async () => {
    const res = await fetch("/api/rooms/claim");
    const data = await res.json().catch(() => ({}));
    const next: Record<string, string> = {};
    (data.reservations ?? []).forEach(
      (r: { nodeId: string; professor: string }) => {
        next[r.nodeId] = r.professor;
      },
    );
    setClaims(next);
  }, []);

  const setPanel = (next: Panel) => {
    setPanelState(next);
    try {
      sessionStorage.setItem(PANEL_KEY, next);
    } catch {}
    window.scrollTo(0, 0);
  };

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch("/api/teacher/session", { cache: "no-store" });
      if (!res.ok) throw new Error("session");
      const data = await res.json();
      // The role is decided on the server on every request.
      const nextRole: Role | null =
        data.role === "superadmin" || data.role === "admin" || data.role === "teacher"
          ? data.role
          : null;
      const prev = lastRole.current;
      lastRole.current = nextRole;
      setTeacher(data.teacher ?? null);
      setRole(nextRole);
      setRooms(data.rooms ?? []);
      if (nextRole === "admin") {
        if (prev === "teacher") {
          setRoleNotice("You've been given Admin access. Open the Admin Dashboard any time from the switch above.");
        } else if (prev === null) {
          try {
            if (sessionStorage.getItem(PANEL_KEY) === "admin") setPanelState("admin");
          } catch {}
        }
      } else if (prev === "admin" && nextRole === "teacher") {
        // Revoked: back to the Teacher Dashboard, nothing else changes.
        setPanelState("teacher");
        setRoleNotice("Your Admin access was removed by the Super Admin. Your Teacher Dashboard and rooms are unchanged.");
      }
      if (data.permissions?.claimRooms) await loadClaims();
    } catch {
      setError(
        "Couldn't reach the server. Check that npm run dev is running, then refresh.",
      );
    } finally {
      setLoading(false);
    }
  }, [loadClaims]);

  useEffect(() => {
    const timer = setTimeout(loadSession, 0);
    return () => clearTimeout(timer);
  }, [loadSession]);

  // Role changes apply immediately on the server; pick them up here too
  // (on return to the tab, and every 30 seconds while signed in).
  useEffect(() => {
    if (!teacher) return;
    const refresh = () => {
      if (document.visibilityState === "visible") loadSession();
    };
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [teacher, loadSession]);

  const login = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    let res: Response;
    try {
      res = await fetch("/api/teacher/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, pin }),
      });
    } catch {
      return setError("Couldn't reach the server. Check your connection and try again.");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return setError(
        data.error ?? `Login failed (server error ${res.status}). Please try again later.`,
      );
    }
    setPin("");
    await loadSession();
  };

  // One logout for every view (teacher, admin, desktop and mobile).
  const logout = async () => {
    try {
      const res = await fetch("/api/teacher/logout", { method: "POST" });
      if (!res.ok) throw new Error(`logout ${res.status}`);
    } catch {
      // The session cookie is only cleared by the server; don't pretend
      // the user is signed out if that request failed.
      window.alert("Couldn't log out. Check your connection and try again.");
      return;
    }
    setTeacher(null);
    setRole(null);
    lastRole.current = null;
    setPanelState("teacher");
    setRoleNotice(null);
    try {
      sessionStorage.removeItem(PANEL_KEY);
    } catch {}
    setRooms([]);
    setClaims({});
    setFilter("");
    setError("");
    // Back to the plain login page (drops the admin section in the URL hash).
    window.history.replaceState(null, "", "/teacher");
    window.scrollTo(0, 0);
  };

  const toggle = async (room: Room) => {
    setError("");
    const mine = claims[room.id] === teacher;
    const res = await fetch("/api/rooms/claim", {
      method: mine ? "DELETE" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nodeId: room.id }),
    });
    if (!res.ok) {
      const data = await res.json();
      setError(data.error ?? "Something went wrong.");
      if (res.status === 401) setTeacher(null);
    }
    setJustClaimed(res.ok && !mine ? room.id : null);
    await loadClaims();
  };

  const grouped = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const map = new Map<string, Room[]>();
    rooms
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .forEach((r) => map.set(r.place, [...(map.get(r.place) ?? []), r]));
    return Array.from(map.entries());
  }, [rooms, filter]);

  if (loading)
    return (
      <p className="sub" style={{ textAlign: "center", marginTop: 48 }}>
        Loading…
      </p>
    );

  if (!teacher) {
    return (
      <form
        className="card"
        onSubmit={login}
        style={{ maxWidth: 400, margin: "48px auto", display: "grid", gap: 12 }}
      >
        <h1 className="pageTitle">Teacher Portal</h1>
        <input
          className="input"
          placeholder="Username"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="username"
        />
        <input
          className="input"
          type="password"
          placeholder="Password"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          autoComplete="current-password"
        />
        {error && (
          <div style={{ color: "var(--danger)", fontSize: "0.9rem" }}>
            {error}
          </div>
        )}
        <button className="btn" disabled={!name || !pin}>
          Log in
        </button>
      </form>
    );
  }

  if (role === "superadmin") {
    return <AdminDashboard adminName={teacher} onLogout={logout} role="superadmin" />;
  }

  const isAdmin = role === "admin";
  const notice = roleNotice && (
    <div className="roleNotice" role="status">
      <Icon name="info" size={18} />
      <span>{roleNotice}</span>
      <button type="button" onClick={() => setRoleNotice(null)} aria-label="Dismiss">
        <Icon name="x" size={16} />
      </button>
    </div>
  );

  if (isAdmin && panel === "admin") {
    return (
      <>
        <PanelSwitch panel={panel} onChange={setPanel} />
        {notice}
        <AdminDashboard
          adminName={teacher}
          onLogout={logout}
          role="admin"
          onAccessLost={loadSession}
        />
      </>
    );
  }

  const mine = rooms.filter((r) => claims[r.id] === teacher);

  return (
    <>
      {isAdmin && <PanelSwitch panel={panel} onChange={setPanel} />}
      {notice}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <h1 className="pageTitle">Teacher Portal</h1>
          <p className="sub">
            Signed in as <strong>{teacher}</strong>
            {isAdmin && <span className="roleTag">Admin</span>}
            {mine.length > 0
              ? ` · currently in ${mine.map((r) => r.name).join(", ")}`
              : " · no room claimed"}
          </p>
        </div>
        <button className="btnGhost" onClick={logout}>
          Log out
        </button>
      </div>

      {mine.length > 0 && (
        <div className="claimBanner" role="status">
          <span className="claimBannerIcon" aria-hidden="true">
            <Icon name="pin" size={20} />
          </span>
          <div className="claimBannerText">
            <strong>
              {justClaimed && mine.some((r) => r.id === justClaimed) ? "Room claimed · " : "Your room · "}
              {mine.map((r) => r.name.replace(/ \(.*\)$/, "")).join(", ")}
            </strong>
            <span>{mine[0].place}</span>
          </div>
          <Link href={roomMapHref(mine[0].id)} className="btn claimBannerGo">
            <Icon name="map" size={17} /> View on map
          </Link>
        </div>
      )}

      <input
        className="input"
        placeholder="Search rooms"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        style={{ maxWidth: 360, marginBottom: 16 }}
      />
      {error && (
        <div style={{ color: "var(--danger)", marginBottom: 12 }}>{error}</div>
      )}

      {grouped.map(([place, list]) => (
        <section key={place} style={{ marginBottom: 22 }}>
          <h2 style={{ fontSize: "1rem", color: "var(--muted)" }}>{place}</h2>
          <div className="grid3" style={{ marginTop: 8 }}>
            {list.map((r) => {
              const holder = claims[r.id];
              const isMine = holder === teacher;
              return (
                <div
                  key={r.id}
                  className="card"
                  style={{
                    padding: 16,
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <div>
                    <strong>{r.name.replace(/ \(.*\)$/, "")}</strong>
                    <div
                      style={{
                        fontSize: "0.82rem",
                        color: holder
                          ? isMine
                            ? "var(--ok)"
                            : "var(--danger)"
                          : "var(--muted)",
                      }}
                    >
                      {holder
                        ? isMine
                          ? "You're here"
                          : `Claimed by ${holder}`
                        : "Available"}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flex: "none" }}>
                    {isMine && (
                      <Link
                        href={roomMapHref(r.id)}
                        className="btnGhost"
                        aria-label={`View ${r.name} on the map`}
                        title="View on map"
                        style={{ padding: "0 12px" }}
                      >
                        <Icon name="map" size={17} />
                      </Link>
                    )}
                    <button
                      className={isMine ? "btnGhost" : "btn"}
                      disabled={!!holder && !isMine}
                      onClick={() => toggle(r)}
                    >
                      {isMine ? "Leave" : mine.length > 0 ? "Move here" : "Claim"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {grouped.length === 0 && <p className="sub">No rooms match.</p>}
    </>
  );
}
