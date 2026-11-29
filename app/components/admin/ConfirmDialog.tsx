"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./Admin.module.css";
import { IconClose } from "./icons";

/** Modal confirmation used before role changes and permanent deletions. */
export default function ConfirmDialog({
  title,
  children,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <div
      className={styles.overlay}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <div className={styles.dialogHead}>
          <h2 id="confirm-title" className={styles.panelTitle}>
            {title}
          </h2>
          <button type="button" className={styles.iconBtn} onClick={onCancel} aria-label="Close" disabled={busy}>
            <IconClose />
          </button>
        </div>
        <div className={styles.dialogBody}>{children}</div>
        <div className={styles.dialogFoot}>
          <button type="button" className={styles.btnGhost} onClick={onCancel} disabled={busy} ref={cancelRef}>
            Cancel
          </button>
          <button
            type="button"
            className={danger ? styles.btnDanger : styles.btn}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
