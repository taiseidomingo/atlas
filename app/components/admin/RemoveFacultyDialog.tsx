"use client";

import { useEffect, useState } from "react";
import styles from "./Admin.module.css";
import { IconClose } from "./icons";

interface Activity {
  id: string;
  roomName: string;
  floor: string;
  checkIn: string;
  checkOut: string | null;
  status: string;
}

type Choice = "account" | "everything";

/**
 * Removing a faculty account, in two clearly separate ways:
 *   1. remove the account and keep its room activity history, or
 *   2. remove the account and permanently delete that history
 *      (shown first, then confirmed a second time).
 */
export default function RemoveFacultyDialog({
  account,
  onCancel,
  onDone,
}: {
  account: { id: string; displayName: string; username: string; isAdmin?: boolean };
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [activities, setActivities] = useState<Activity[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [choice, setChoice] = useState<Choice>("account");
  const [step, setStep] = useState<"choose" | "confirm">("choose");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/teachers/${account.id}/activities`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "Couldn't load this faculty member's activity.");
        if (!cancelled) setActivities(data.activities ?? []);
      })
      .catch((e: Error) => !cancelled && setLoadError(e.message));
    return () => {
      cancelled = true;
    };
  }, [account.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  const count = activities?.length ?? 0;

  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      const withActivities = choice === "everything";
      const res = await fetch(
        `/api/admin/teachers/${account.id}${withActivities ? "?activities=delete" : ""}`,
        { method: "DELETE" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't remove this account.");
      onDone(
        withActivities
          ? `Removed ${account.displayName}'s account and ${data.activitiesDeleted ?? 0} activity record${
              data.activitiesDeleted === 1 ? "" : "s"
            }.`
          : `Removed ${account.displayName}'s account. Their room activity history was kept.`,
      );
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div
      className={styles.overlay}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className={`${styles.dialog} ${styles.dialogWide}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="remove-faculty-title"
      >
        <div className={styles.dialogHead}>
          <div>
            <h2 id="remove-faculty-title" className={styles.panelTitle}>
              {step === "choose" ? "Remove faculty account" : "Delete activity permanently?"}
            </h2>
            <p className={styles.panelHint}>
              {account.displayName} · @{account.username}
              {account.isAdmin ? " · Admin" : ""}
            </p>
          </div>
          <button type="button" className={styles.iconBtn} onClick={onCancel} aria-label="Close" disabled={busy}>
            <IconClose />
          </button>
        </div>

        {step === "choose" ? (
          <div className={styles.dialogBody}>
            <p className={styles.panelHint} style={{ margin: 0 }}>
              The account is deleted and any room it holds is released. Choose what happens to its
              room activity history. Other faculty members&apos; records are never affected.
            </p>

            <div className={styles.subheading}>
              Activity recorded for this faculty member{" "}
              {activities && <span className={styles.navCount}>{count}</span>}
            </div>
            {loadError ? (
              <div className={`${styles.notice} ${styles.noticeError}`} role="alert">
                {loadError}
              </div>
            ) : !activities ? (
              <div className={styles.empty}>Loading activity…</div>
            ) : count === 0 ? (
              <div className={styles.empty}>No room activity is recorded for this account.</div>
            ) : (
              <div className={`${styles.tableWrap} ${styles.activityPreview}`}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Room</th>
                      <th>Floor</th>
                      <th>Claimed</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activities.map((a) => (
                      <tr key={a.id}>
                        <td>{a.roomName}</td>
                        <td>{a.floor || "—"}</td>
                        <td>{new Date(a.checkIn).toLocaleString()}</td>
                        <td>{a.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className={styles.choiceList} role="radiogroup" aria-label="What to remove">
              <label className={`${styles.choice} ${choice === "account" ? styles.choiceOn : ""}`}>
                <input
                  type="radio"
                  name="remove-choice"
                  checked={choice === "account"}
                  onChange={() => setChoice("account")}
                />
                <span>
                  <strong>Remove faculty account</strong>
                  <span>Keep the activity history above in the activity logs and reports.</span>
                </span>
              </label>
              <label
                className={`${styles.choice} ${choice === "everything" ? styles.choiceOn : ""} ${
                  count === 0 ? styles.choiceDisabled : ""
                }`}
              >
                <input
                  type="radio"
                  name="remove-choice"
                  checked={choice === "everything"}
                  disabled={count === 0}
                  onChange={() => setChoice("everything")}
                />
                <span>
                  <strong>Remove faculty account and associated activities</strong>
                  <span>
                    Also permanently delete {count === 1 ? "this activity record" : `these ${count} activity records`}.
                  </span>
                </span>
              </label>
            </div>
            {error && (
              <div className={`${styles.notice} ${styles.noticeError}`} role="alert">
                {error}
              </div>
            )}
          </div>
        ) : (
          <div className={styles.dialogBody}>
            <div className={`${styles.notice} ${styles.noticeError}`} role="alert">
              <span>
                This permanently deletes <strong>{count}</strong> room activity record
                {count === 1 ? "" : "s"} for <strong>{account.displayName}</strong> and removes their
                account. It can&apos;t be undone, and these records will no longer appear in activity logs or
                usage reports.
              </span>
            </div>
            <p className={styles.panelHint} style={{ margin: 0 }}>
              Activity recorded for other faculty members is not affected.
            </p>
            {error && (
              <div className={`${styles.notice} ${styles.noticeError}`} role="alert">
                {error}
              </div>
            )}
          </div>
        )}

        <div className={styles.dialogFoot}>
          {step === "confirm" ? (
            <button type="button" className={styles.btnGhost} onClick={() => setStep("choose")} disabled={busy}>
              Back
            </button>
          ) : (
            <button type="button" className={styles.btnGhost} onClick={onCancel} disabled={busy}>
              Cancel
            </button>
          )}
          {step === "choose" && choice === "everything" ? (
            <button
              type="button"
              className={styles.btnDanger}
              onClick={() => setStep("confirm")}
              disabled={busy || !activities}
            >
              Continue
            </button>
          ) : (
            <button
              type="button"
              className={styles.btnDanger}
              onClick={remove}
              disabled={busy || (!activities && !loadError)}
            >
              {busy
                ? "Removing…"
                : step === "confirm"
                  ? `Delete account and ${count} record${count === 1 ? "" : "s"}`
                  : "Remove account"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
