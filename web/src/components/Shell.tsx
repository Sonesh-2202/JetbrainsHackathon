import { useState, type ReactNode } from "react";
import { setQuery, type Route } from "../router";
import { fmtInt, dateRange } from "../lib/format";
import type { TeamFile } from "../lib/data";
import { SIDE_LABEL, type WindowFilter } from "../lib/selectors";
import { getLastTarget } from "../lib/prefs";
import { setSound, soundOn } from "../lib/sound";
import { ShortcutOverlay } from "./ShortcutOverlay";
import styles from "./Shell.module.css";

function SoundToggle() {
  const [on, setOn] = useState(soundOn);
  return (
    <button
      type="button"
      className={`mono ${styles.help}`}
      aria-pressed={on}
      onClick={() => {
        setSound(!on);
        setOn(!on);
      }}
    >
      Sound {on ? "on" : "off"}
    </button>
  );
}

export type Module = "scout" | "utility" | "operator" | "mirror" | "method" | "matchup";

interface ShellProps {
  module: Module | null;
  teamId: string | null;
  map: string | null;
  team: TeamFile | null;
  side: string | null;
  window?: WindowFilter;
  mirror?: boolean;
  route: Route;
  children: ReactNode;
}

const MODULES: { key: Module; label: string; key_: string }[] = [
  { key: "scout", label: "Scout select", key_: "1" },
  { key: "utility", label: "Utility map", key_: "2" },
  { key: "operator", label: "Operator watch", key_: "3" },
  { key: "mirror", label: "Mirror scout", key_: "4" },
  { key: "method", label: "Method", key_: "5" },
  { key: "matchup", label: "Matchup", key_: "6" },
];

export function Shell({ module, teamId, map, team, side, mirror = false, route, children }: ShellProps) {
  const hrefFor = (m: Module): string => {
    if (m === "scout") return "#/app";
    if (m === "method") return "#/method";
    if (m === "matchup") {
      const opp = teamId && teamId !== "79" ? teamId : "96";
      const targetMap = map ?? "lotus";
      return `#/app/79/vs/${opp}/${targetMap}`;
    }
    if (m === "mirror") return teamId && mirror ? `#/app/mirror/${teamId}` : "#/app/mirror/79";
    const fallback = getLastTarget();
    const targetTeam = teamId ?? fallback.team;
    const targetMap = map ?? fallback.map;
    return `#/app/${targetTeam}/${targetMap}/${m}`;
  };
  const showRail = module !== null;
  const help = route.query.get("help") === "1";
  return (
    <div className={`${styles.shell} ${mirror ? styles.mirror : ""}`}>
      <header className={styles.top}>
        <a href="#/" className={`display ${styles.wordmark}`}>
          Skyline Scout
        </a>
        <nav className={`mono ${styles.crumbs}`} aria-label="Breadcrumb">
          {team ? <span>{team.name.toUpperCase()}</span> : null}
          {map ? <span>{map.toUpperCase()}</span> : null}
          {side && (module === "utility" || module === "operator") ? (
            <span>{SIDE_LABEL[side as "attacker" | "defender"] ?? side}</span>
          ) : null}
        </nav>
        <div className={styles.coverage}>
          <SoundToggle />
          {team ? (
            <span className="mono">
              {team.coverage.series} series · {fmtInt(team.coverage.rounds)} rounds ·{" "}
              {dateRange(team.coverage.started_min, team.coverage.started_max)}
            </span>
          ) : null}
          <button
            type="button"
            className={`mono ${styles.help}`}
            aria-expanded={help}
            onClick={() => setQuery({ help: help ? null : "1" })}
          >
            Keys ?
          </button>
        </div>
      </header>

      <div className={showRail ? styles.body : styles.bodyFull}>
        {showRail ? (
          <nav className={styles.rail} aria-label="Modules">
            <ul>
              {MODULES.map((m) => (
                <li key={m.key}>
                  <a
                    href={hrefFor(m.key)}
                    className={`mono ${styles.railLink} ${module === m.key ? styles.railOn : ""}`}
                    aria-current={module === m.key ? "page" : undefined}
                  >
                    <span className={styles.railKey}>{m.key_}</span>
                    {m.label}
                  </a>
                </li>
              ))}
            </ul>
            <p className={`mono ${styles.railNote}`}>[ ] maps · A D side · Space replay · Z view</p>
          </nav>
        ) : null}
        <main id="main" className={styles.main} tabIndex={-1}>
          {children}
        </main>
      </div>

      <footer className={styles.footer}>
        <p>
          Built for the Cloud9 x JetBrains Sky's The Limit Hackathon 2026. Match data provided by GRID. VALORANT and
          League of Legends are trademarks of Riot Games, Inc. This project is not endorsed by Riot Games.
        </p>
        <p className="mono">
          Data coordinates (u, v) are mirrored (det = -1) vs. the in-game minimap; site callouts A / B / C are verified
          per map.
        </p>
      </footer>
      {help ? <ShortcutOverlay onClose={() => setQuery({ help: null })} /> : null}
    </div>
  );
}
