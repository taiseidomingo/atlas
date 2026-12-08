"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import Icon, { type IconName } from "./Icon";
import { roomCategory } from "./CampusMap";
import { buildPlaceIndex, scorePlaces, type Place } from "@/lib/placeSearch";
import type { NameLookup } from "@/lib/routeGuide";
import styles from "./MapExplore.module.css";

/* =====================================================================
   Places, grouped by what people come looking for
   ===================================================================== */

export type ExploreCat = "office" | "classroom" | "lab" | "facility" | "cr" | "outdoor";

export const EXPLORE_CATS: {
  id: ExploreCat;
  label: string;
  short: string;
  icon: IconName;
  hint: string;
}[] = [
  { id: "office", label: "Offices", short: "Offices", icon: "briefcase", hint: "Registrar, cashier, deans" },
  { id: "classroom", label: "Classrooms", short: "Classrooms", icon: "book", hint: "Lecture rooms, floor by floor" },
  { id: "lab", label: "Laboratories", short: "Labs", icon: "flask", hint: "Computer and science labs" },
  { id: "facility", label: "Facilities", short: "Facilities", icon: "star", hint: "Library, halls, gym" },
  { id: "cr", label: "Comfort rooms", short: "Restrooms", icon: "droplet", hint: "On every floor" },
  { id: "outdoor", label: "Around campus", short: "Outdoors", icon: "tree", hint: "Gates, canteen, open areas" },
];
const CAT_BY_ID = Object.fromEntries(EXPLORE_CATS.map((c) => [c.id, c])) as Record<
  ExploreCat,
  (typeof EXPLORE_CATS)[number]
>;

export type ExplorePlace = Place & { cat: ExploreCat };

function placeCat(p: Place): ExploreCat | null {
  const c = roomCategory(p.type, p.name);
  if (!p.building) {
    if (c === "cr" || c === "facility") return c;
    return "outdoor";
  }
  if (c === "stairs" || c === "storage") return null;
  if (c === "other") return "facility";
  return c;
}

const POPULAR = ["Registrar", "Cashier", "Library", "Canteen", "Guidance", "Clinic", "Gymnasium", "OSAS"];

/** Every place a visitor would look for, with its category, plus the full search index. */
export function useExplorePlaces(names: NameLookup) {
  return useMemo(() => {
    const index = buildPlaceIndex(names);
    const places: ExplorePlace[] = [];
    const seen = new Set<string>();
    for (const p of index) {
      if (p.rank !== 0) continue;
      const cat = placeCat(p);
      if (!cat) continue;
      const key = p.id;
      if (seen.has(key)) continue;
      seen.add(key);
      places.push({ ...p, cat });
    }
    const popular: ExplorePlace[] = [];
    for (const q of POPULAR) {
      const hit = scorePlaces(q, index).find((s) => s.place.rank === 0 && s.coverage >= 0.5);
      const place = hit && places.find((p) => p.id === hit.place.id);
      if (place && !popular.some((p) => p.id === place.id)) popular.push(place);
    }
    return { index, places, popular };
  }, [names]);
}

/** Search results: whole-word matches first, then names that contain the text. */
function searchPlaces(query: string, index: Place[], places: ExplorePlace[]): Place[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const out: Place[] = [];
  const add = (p: Place) => {
    if (!out.some((o) => o.id === p.id)) out.push(p);
  };
  scorePlaces(q, index)
    .filter((s) => s.place.rank <= 1)
    .slice(0, 6)
    .forEach((s) => add(s.place));
  places
    .filter((p) => p.name.toLowerCase().includes(q))
    .sort(
      (a, b) =>
        Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)) ||
        a.name.length - b.name.length,
    )
    .forEach(add);
  return out.slice(0, 7);
}

function catOf(p: Place): ExploreCat {
  return (p as ExplorePlace).cat ?? placeCat(p) ?? "facility";
}

function PlaceBadge({ cat, size = 36 }: { cat: ExploreCat; size?: number }) {
  return (
    <span className={`${styles.badge} ${styles[`b_${cat}`]}`} style={{ width: size, height: size }} aria-hidden="true">
      <Icon name={CAT_BY_ID[cat].icon} size={Math.round(size * 0.5)} />
    </span>
  );
}

/* =====================================================================
   Search field with live results
   ===================================================================== */

export function MapSearch({
  index,
  places,
  onPick,
  onAsk,
  onFocusChange,
  leading,
  inputRef,
}: {
  index: Place[];
  places: ExplorePlace[];
  onPick: (id: string) => void;
  onAsk: (question: string) => void;
  onFocusChange?: (focused: boolean) => void;
  /** Shown inside the field on the left (the menu button on phones). */
  leading?: ReactNode;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const results = useMemo(() => searchPlaces(query, index, places), [query, index, places]);
  const q = query.trim();
  const total = results.length + (q ? 1 : 0);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) {
        setOpen(false);
        onFocusChange?.(false);
      }
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open, onFocusChange]);

  const finish = () => {
    setQuery("");
    setOpen(false);
    onFocusChange?.(false);
    (document.activeElement as HTMLElement | null)?.blur?.();
  };
  const choose = (i: number) => {
    if (i < results.length) {
      onPick(results[i].id);
      finish();
    } else if (q) {
      onAsk(q);
      finish();
    }
  };

  return (
    <div className={styles.search} ref={wrap}>
      <form
        className={`${styles.searchField} ${open && q ? styles.searchOpen : ""}`}
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          choose(active);
        }}
      >
        {leading}
        {!leading && <Icon name="search" size={19} className={styles.searchIcon} />}
        <input
          ref={inputRef}
          className={styles.searchInput}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => {
            setOpen(true);
            onFocusChange?.(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, Math.max(0, total - 1)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === "Escape") {
              finish();
            }
          }}
          placeholder="Search rooms, offices, buildings"
          aria-label="Search places"
          role="combobox"
          aria-expanded={open && !!q}
          aria-controls={listId}
          aria-autocomplete="list"
          enterKeyHint="search"
        />
        {q && (
          <button type="button" className={styles.searchClear} onClick={() => setQuery("")} aria-label="Clear search">
            <Icon name="x" size={16} />
          </button>
        )}
      </form>

      {open && q && (
        <ul className={styles.results} id={listId} role="listbox" aria-label="Places">
          {results.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                className={`${styles.result} ${i === active ? styles.resultOn : ""}`}
                onClick={() => choose(i)}
                onMouseEnter={() => setActive(i)}
              >
                <PlaceBadge cat={catOf(p)} size={34} />
                <span className={styles.resultText}>
                  <strong>{p.name}</strong>
                  <span>{p.context}</span>
                </span>
              </button>
            </li>
          ))}
          {results.length === 0 && <li className={styles.noResults}>No place by that name yet.</li>}
          <li role="option" aria-selected={active === results.length}>
            <button
              type="button"
              className={`${styles.result} ${styles.resultAsk} ${active === results.length ? styles.resultOn : ""}`}
              onClick={() => choose(results.length)}
              onMouseEnter={() => setActive(results.length)}
            >
              <span className={`${styles.badge} ${styles.b_ask}`} style={{ width: 34, height: 34 }} aria-hidden="true">
                <Icon name="sparkle" size={17} />
              </span>
              <span className={styles.resultText}>
                <strong>Ask ATLAS “{q}”</strong>
                <span>Professors, directions and campus questions</span>
              </span>
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}

/* =====================================================================
   Category chips over the map
   ===================================================================== */

export function CategoryChips({
  active,
  onChoose,
  leading,
}: {
  active: ExploreCat | null;
  onChoose: (cat: ExploreCat | null) => void;
  leading?: ReactNode;
}) {
  return (
    <div className={styles.chips} role="toolbar" aria-label="Browse places by category">
      {leading}
      {EXPLORE_CATS.map((c) => (
        <button
          key={c.id}
          type="button"
          className={`${styles.chip} ${active === c.id ? styles.chipOn : ""}`}
          aria-pressed={active === c.id}
          onClick={() => onChoose(active === c.id ? null : c.id)}
        >
          <Icon name={c.icon} size={16} className={styles[`ci_${c.id}`]} />
          {c.short}
        </button>
      ))}
    </div>
  );
}

/* =====================================================================
   Explore tab: discover, browse a category, open a building
   ===================================================================== */

export interface ExploreBuilding {
  id: string;
  name: string;
  floors: number;
}

export function ExplorePanel({
  places,
  popular,
  cat,
  onCat,
  onPick,
  buildings,
  onBuilding,
  onAsk,
}: {
  places: ExplorePlace[];
  popular: ExplorePlace[];
  cat: ExploreCat | null;
  onCat: (cat: ExploreCat | null) => void;
  onPick: (id: string) => void;
  buildings: ExploreBuilding[];
  onBuilding: (id: string) => void;
  onAsk: () => void;
}) {
  const counts = useMemo(() => {
    const m = {} as Record<ExploreCat, number>;
    EXPLORE_CATS.forEach((c) => (m[c.id] = 0));
    places.forEach((p) => (m[p.cat] += 1));
    return m;
  }, [places]);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [cat]);

  if (cat) {
    const meta = CAT_BY_ID[cat];
    const list = places.filter((p) => p.cat === cat);
    const groups: { context: string; items: ExplorePlace[] }[] = [];
    [...list]
      .sort((a, b) => {
        const ab = a.building ? 1 : 0;
        const bb = b.building ? 1 : 0;
        return (
          ab - bb ||
          a.context.localeCompare(b.context) ||
          a.name.localeCompare(b.name, undefined, { numeric: true })
        );
      })
      .forEach((p) => {
        const g = groups.find((x) => x.context === p.context);
        if (g) g.items.push(p);
        else groups.push({ context: p.context, items: [p] });
      });
    return (
      <div className={styles.explore} ref={scroller}>
        <div className={styles.listHead}>
          <button type="button" className={styles.backBtn} onClick={() => onCat(null)} aria-label="All categories">
            <Icon name="arrowLeft" size={18} />
          </button>
          <PlaceBadge cat={cat} size={40} />
          <div className={styles.listTitle}>
            <strong>{meta.label}</strong>
            <span>
              {list.length} {list.length === 1 ? "place" : "places"}
            </span>
          </div>
        </div>
        {groups.map((g) => (
          <section key={g.context} className={styles.group}>
            <h4 className={styles.groupTitle}>{g.context}</h4>
            <ul className={styles.rows}>
              {g.items.map((p) => (
                <li key={p.id}>
                  <button type="button" className={styles.row} onClick={() => onPick(p.id)}>
                    <span className={`${styles.rowDot} ${styles[`d_${p.cat}`]}`} aria-hidden="true" />
                    <span className={styles.rowName}>{p.name}</span>
                    <Icon name="chevronRight" size={16} className={styles.rowGo} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {list.length === 0 && <p className={styles.emptyNote}>Nothing listed here yet.</p>}
      </div>
    );
  }

  return (
    <div className={styles.explore} ref={scroller}>
      <header className={styles.hero}>
        <span className={styles.eyebrow}>
          <Icon name="compass" size={14} /> Explore CvSU Imus
        </span>
        <h2>Where to today?</h2>
        <p>Tap any place on the map, or browse what&apos;s around campus.</p>
      </header>

      {popular.length > 0 && (
        <section className={styles.section}>
          <h3 className={styles.sectionTitle}>Popular spots</h3>
          <div className={styles.popular}>
            {popular.map((p) => (
              <button key={p.id} type="button" className={styles.popChip} onClick={() => onPick(p.id)}>
                <span className={`${styles.rowDot} ${styles[`d_${p.cat}`]}`} aria-hidden="true" />
                {p.name}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>Browse by category</h3>
        <div className={styles.catGrid}>
          {EXPLORE_CATS.map((c, i) => (
            <button
              key={c.id}
              type="button"
              className={styles.catCard}
              style={{ animationDelay: `${i * 35}ms` }}
              onClick={() => onCat(c.id)}
            >
              <PlaceBadge cat={c.id} size={38} />
              <span className={styles.catText}>
                <strong>{c.label}</strong>
                <span>{counts[c.id]} places</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>Buildings &amp; floor plans</h3>
        <ul className={styles.rows}>
          {buildings.map((b) => (
            <li key={b.id}>
              <button type="button" className={styles.buildingRow} onClick={() => onBuilding(b.id)}>
                <span className={styles.buildingIcon} aria-hidden="true">
                  <Icon name="building" size={18} />
                </span>
                <span className={styles.rowText}>
                  <strong>{b.name}</strong>
                  <span>
                    {b.floors > 1 ? `${b.floors} floors` : "1 floor"} ·{" "}
                    {places.filter((p) => p.building === b.id).length} places
                  </span>
                </span>
                <Icon name="chevronRight" size={16} className={styles.rowGo} />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <button type="button" className={styles.askCard} onClick={onAsk}>
        <span className={styles.askIcon} aria-hidden="true">
          <Icon name="sparkle" size={20} />
        </span>
        <span className={styles.rowText}>
          <strong>Can&apos;t find it?</strong>
          <span>Ask ATLAS about a room, office or professor.</span>
        </span>
        <Icon name="arrowRight" size={18} className={styles.rowGo} />
      </button>
    </div>
  );
}

/* =====================================================================
   Menu drawer (hamburger): every feature, grouped by what it's for
   ===================================================================== */

export interface DrawerItem {
  icon: IconName;
  label: string;
  hint?: string;
  href?: string;
  onSelect?: () => void;
  active?: boolean;
  /** Stay in the menu after choosing it, to see the result there. */
  keepOpen?: boolean;
}

export function MapDrawer({
  open,
  onClose,
  sections,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  sections: { title: string; items: DrawerItem[] }[];
  footer?: string;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key !== "Tab" || !panelRef.current) return;
      // Keep keyboard focus inside the open menu.
      const items = panelRef.current.querySelectorAll<HTMLElement>("a, button");
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [open, onClose]);

  return (
    <div className={`${styles.drawerRoot} ${open ? styles.drawerOpen : ""}`} aria-hidden={!open} inert={!open}>
      <div className={styles.drawerScrim} onClick={onClose} />
      <div className={styles.drawer} role="dialog" aria-modal="true" aria-label="Menu" ref={panelRef}>
        <div className={styles.drawerHead}>
          <Link href="/" className={styles.brand} onClick={onClose}>
            <span className={styles.brandMark} aria-hidden="true">
              <Icon name="pin" size={18} strokeWidth={2.2} />
            </span>
            <span className={styles.brandText}>
              <strong>ATLAS</strong>
              <span>CvSU Imus Campus Guide</span>
            </span>
          </Link>
          <button type="button" className={styles.drawerClose} onClick={onClose} aria-label="Close menu" ref={closeRef}>
            <Icon name="x" size={20} />
          </button>
        </div>
        <nav className={styles.drawerBody} aria-label="ATLAS features">
          {sections.map((s) => (
            <Fragment key={s.title}>
              <h3 className={styles.drawerTitle}>{s.title}</h3>
              <ul className={styles.drawerList}>
                {s.items.map((item) => {
                  const inner = (
                    <>
                      <span className={styles.drawerIcon} aria-hidden="true">
                        <Icon name={item.icon} size={19} />
                      </span>
                      <span className={styles.rowText}>
                        <strong>{item.label}</strong>
                        {item.hint && <span>{item.hint}</span>}
                      </span>
                      {item.active && <Icon name="check" size={17} className={styles.drawerCheck} />}
                    </>
                  );
                  return (
                    <li key={item.label}>
                      {item.href ? (
                        <Link href={item.href} className={styles.drawerItem} onClick={onClose}>
                          {inner}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          className={styles.drawerItem}
                          aria-pressed={item.active}
                          onClick={() => {
                            if (!item.keepOpen) onClose();
                            item.onSelect?.();
                          }}
                        >
                          {inner}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Fragment>
          ))}
          {footer && <p className={styles.drawerFooter}>{footer}</p>}
        </nav>
      </div>
    </div>
  );
}
