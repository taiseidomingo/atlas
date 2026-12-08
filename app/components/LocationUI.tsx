"use client";

import { useState, type ReactNode } from "react";
import Icon from "./Icon";
import { useMapScale } from "./ZoomPan";
import { CAMPUS_VIEWBOX } from "@/lib/mapData";
import { CONNECTION_LABEL, useConnection } from "@/lib/connection";
import { useNav } from "@/lib/navStore";
import { liveLocation, useLocation } from "@/lib/locationStore";
import { locationStatus, settingsHelp } from "@/lib/locationText";
import { routingNodeById } from "@/lib/routingGraph";
import { useMobileUi } from "@/lib/useMobileUi";
import styles from "./LocationUI.module.css";

/**
 * Everything on screen about the user's own location. These components read
 * the location themselves, so a new GPS reading redraws only them and not
 * the whole map.
 */

function platform(): Parameters<typeof settingsHelp>[0] {
  if (document.documentElement.dataset.app === "native") return "native";
  if (/android/i.test(navigator.userAgent)) return "android";
  return /iphone|ipad/i.test(navigator.userAgent) ? "ios" : "other";
}

// ---- on the map -------------------------------------------------------------

/** Blue dot with its accuracy area, direction, and the way to the walkway. */
export function UserLocationMarker() {
  const { point, radius, foot, facing, level } = useLocation();
  const { live, start, dest } = useNav();
  const { baseWidth } = useMapScale();
  const mobile = useMobileUi();
  if (!point || !radius) return null;

  const k = (mobile ? 0.9 : 1) / Math.max(0.0001, baseWidth / CAMPUS_VIEWBOX.w);
  const node = live && dest && start ? routingNodeById.get(start) : null;
  const place = { transform: `translate(${point.x}px, ${point.y}px)` };
  const unsure = level === "low" || level === "unavailable";
  return (
    <g pointerEvents="none" className={unsure ? styles.unsure : undefined}>
      {node && foot && (
        <polyline
          points={[point, foot, node].map((p) => `${p.x},${p.y}`).join(" ")}
          className={styles.toPath}
          vectorEffect="non-scaling-stroke"
        />
      )}
      <g className={styles.mover} style={place}>
        <ellipse rx={radius.x} ry={radius.y} className={styles.accuracy} vectorEffect="non-scaling-stroke" />
        <g style={{ transform: `scale(calc(${k.toFixed(4)} / var(--zoom, 1)))` }}>
          {facing !== null && (
            <path d="M0 0 L-15 -32 A 35 35 0 0 1 15 -32 Z" className={styles.facing} transform={`rotate(${facing})`} />
          )}
          <circle r={14} className={styles.pulse} />
          <circle r={9} className={styles.dot} />
          <g transform="translate(0 20)" className={styles.hereTag}>
            <rect x={-48} y={0} width={96} height={23} rx={11.5} />
            <text y={12} textAnchor="middle" dominantBaseline="central">
              You are Here
            </text>
          </g>
        </g>
      </g>
      <title>You are Here</title>
    </g>
  );
}

/** The green "A" pin steps aside while the blue dot is Point A. */
export function FixedStartOnly({ children }: { children: ReactNode }) {
  const { point } = useLocation();
  const { live, picking } = useNav();
  return live && point && !picking ? null : children;
}

/** Always-visible button and status over the map. */
export function LocationPill() {
  const s = useLocation();
  const { live } = useNav();
  const status = locationStatus(s);
  if (!s.on) {
    return (
      <button type="button" className={styles.pill} onClick={() => liveLocation.enable()}>
        <Icon name="locate" size={17} /> Use My Current Location
      </button>
    );
  }
  const usable = s.fence === "inside" && !live;
  return (
    <button
      type="button"
      className={styles.pill}
      onClick={() => liveLocation.enable()}
      title={usable ? "Use my location as the start" : "Show where I am"}
    >
      <span className={`${styles.light} ${styles[status!.tone]}`} aria-hidden="true" />
      <span role="status">
        {usable ? "Start from my location" : status!.title}
        {!usable && s.accuracy !== null && s.fence !== "outside" && s.level !== "unavailable" && (
          <small> ±{Math.max(1, s.accuracy)} m</small>
        )}
      </span>
    </button>
  );
}

/** Online, Weak Connection or Offline Mode. */
export function ConnectionChip() {
  const connection = useConnection();
  return (
    <span className={`${styles.chip} ${styles[`chip_${connection}`]}`} role="status">
      {CONNECTION_LABEL[connection]}
    </span>
  );
}

/** Off campus, left campus, back on campus, or no permission. */
export function LocationNotice() {
  const s = useLocation();
  const { notice, problem } = s;
  const text = problem ? locationStatus(s) : null;
  if (!notice && !text) return null;
  return (
    <div className={styles.notice} role="alert">
      <span className={`${styles.noticeIcon} ${notice?.kind === "entered" ? styles.noticeGood : ""}`} aria-hidden="true">
        <Icon name={notice?.kind === "entered" ? "check" : "locate"} size={19} />
      </span>
      <div className={styles.noticeBody}>
        {text && <strong>{text.title}</strong>}
        <p>{notice?.text ?? text?.detail}</p>
        {problem === "denied" && <PermissionHelp />}
      </div>
      <button
        type="button"
        className={styles.noticeClose}
        onClick={() => liveLocation.dismissNotice()}
        aria-label="Close message"
      >
        <Icon name="x" size={18} />
      </button>
    </div>
  );
}

function PermissionHelp() {
  const [open, setOpen] = useState(false);
  return (
    <>
      {open && <p>{settingsHelp(platform())}</p>}
      <div className={styles.noticeActions}>
        <button type="button" onClick={() => liveLocation.enable()}>
          Try again
        </button>
        {!open && (
          <button type="button" onClick={() => setOpen(true)}>
            How to turn it on
          </button>
        )}
      </div>
    </>
  );
}

// ---- in the Route panel -------------------------------------------------------

/** Turn the live start on or off, with its full status. */
export function LocationCard() {
  const s = useLocation();
  const { live } = useNav();
  const status = locationStatus(s);
  return (
    <section className={styles.card} aria-label="Current location">
      {(!s.on || (s.fence === "inside" && !live)) && (
        <button type="button" className={styles.cardButton} onClick={() => liveLocation.enable()}>
          <Icon name="locate" size={18} /> Use My Current Location
        </button>
      )}
      {status ? (
        <div className={styles.cardStatus}>
          <span className={`${styles.light} ${styles[status.tone]}`} aria-hidden="true" />
          <div>
            <strong>{status.title}</strong>
            <p>{status.detail}</p>
            {s.arrived && <p className={styles.arrived}>You have arrived at your destination.</p>}
            {live && status.tone !== "bad" && (
              <p>GPS can&apos;t tell floors apart. If you are inside a building, choose your room under From.</p>
            )}
          </div>
          {s.on && (
            <button type="button" className={styles.cardOff} onClick={() => liveLocation.disable()}>
              Turn off
            </button>
          )}
        </div>
      ) : (
        <p className={styles.cardHint}>
          Works without internet, inside the campus. Your location stays on this device.
        </p>
      )}
    </section>
  );
}
