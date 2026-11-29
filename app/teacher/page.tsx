"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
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

export default function TeacherPage() {
  const [loading, setLoading] = useState(true);
  const [teacher, setTeacher] = useState<string | null>(null);
  const [admin, setAdmin] = useState(false);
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

  const loadSession = useCallback(async () => {
    try {
      const res = await fetch("/api/teacher/session");
      if (!res.ok) throw new Error("session");
      const data = await res.json();
      // Role comes from the signed session cookie, checked on the server.
      const signedInAdmin = data.admin === true;
      setTeacher(data.teacher ?? null);
      setAdmin(signedInAdmin);
      setRooms(data.rooms ?? []);
      if (data.teacher && !signedInAdmin) await loadClaims();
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
    setAdmin(false);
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

  if (admin) {
    return <AdminDashboard adminName={teacher} onLogout={logout} />;
  }

  const mine = rooms.filter((r) => claims[r.id] === teacher);

  return (
    <>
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
