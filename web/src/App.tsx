import { lazy, Suspense, useEffect } from "react";
import { Shell, type Module } from "./components/Shell";
import { Skeleton } from "./components/States";
import viewStyles from "./views/Views.module.css";
import { loadTeam } from "./lib/loader";
import type { TeamFile } from "./lib/data";
import { getLastTarget, setLastTarget } from "./lib/prefs";
import { mapsByRounds } from "./lib/selectors";
import { useAsync } from "./lib/useAsync";
import { navigate, parseHash, setQuery, useRoute, type Route } from "./router";
import LandingView from "./views/LandingView";

const ScoutSelect = lazy(() => import("./views/ScoutSelect"));
const UtilityView = lazy(() => import("./views/UtilityView"));
const OperatorView = lazy(() => import("./views/OperatorView"));
const MethodView = lazy(() => import("./views/MethodView"));
const BriefingView = lazy(() => import("./views/BriefingView"));
const MatchupView = lazy(() => import("./views/MatchupView"));
const PrintView = lazy(() => import("./views/PrintView"));
const PrintMatchupView = lazy(() => import("./views/PrintMatchupView"));
const StyleguideView = lazy(() => import("./views/StyleguideView"));
const CreditsView = lazy(() => import("./views/CreditsView"));

import { SELF_TEAMS } from "./lib/teams";

type Screen =
  | { kind: "landing" }
  | { kind: "scout" }
  | { kind: "briefing"; team: string }
  | { kind: "utility"; team: string; map: string }
  | { kind: "operator"; team: string; map: string }
  | { kind: "matchup"; teamA: string; teamB: string; map: string }
  | { kind: "mirror"; team: string; map: string | null }
  | { kind: "method" }
  | { kind: "print"; team: string }
  | { kind: "printMatchup"; teamA: string; teamB: string }
  | { kind: "styleguide" }
  | { kind: "credits" }
  | { kind: "notfound" };

export function resolve(route: Route): Screen {
  const p = route.path;
  if (p.length === 0) return { kind: "landing" };
  if (p[0] === "app" && p.length === 1) return { kind: "scout" };
  if (p[0] === "app" && p[1] === "mirror" && p.length === 3) {
    return { kind: "mirror", team: p[2], map: route.query.get("map") };
  }
  if (p[0] === "app" && p.length === 3 && p[2] === "briefing") {
    return { kind: "briefing", team: p[1] };
  }
  if (p[0] === "app" && p.length === 5 && p[2] === "vs") {
    return { kind: "matchup", teamA: p[1], teamB: p[3], map: p[4] };
  }
  if (p[0] === "app" && p.length === 4 && (p[3] === "utility" || p[3] === "operator")) {
    return { kind: p[3], team: p[1], map: p[2] };
  }
  if (p[0] === "method" && p.length === 1) return { kind: "method" };
  if (p[0] === "print" && p.length === 4 && p[2] === "vs") {
    return { kind: "printMatchup", teamA: p[1], teamB: p[3] };
  }
  if (p[0] === "print" && p.length === 2) return { kind: "print", team: p[1] };
  if (p[0] === "styleguide" && p.length === 1) return { kind: "styleguide" };
  if (p[0] === "credits" && p.length === 1) return { kind: "credits" };
  return { kind: "notfound" };
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

/**
 * Keyboard shortcuts. Every action changes the URL or navigates, so the state is shareable and the
 * same keys work after a reload. Keys are ignored while typing in a field.
 */
function useShortcuts(screen: Screen, route: Route): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key;
      const inApp = screen.kind === "utility" || screen.kind === "operator";
      if (k === "1") navigate("#/app");
      else if (k === "2") {
        const target = inApp ? { team: (screen as { team: string }).team, map: (screen as { map: string }).map } : getLastTarget();
        navigate(`#/app/${target.team}/${target.map}/utility`);
      } else if (k === "3") {
        const target = inApp ? { team: (screen as { team: string }).team, map: (screen as { map: string }).map } : getLastTarget();
        navigate(`#/app/${target.team}/${target.map}/operator`);
      } else if (k === "4") navigate(`#/app/mirror/${SELF_TEAMS[0]}`);
      else if (k === "5") navigate("#/method");
      else if (k === "6") {
        const opp = inApp ? (screen as { team: string }).team : "96";
        const m = inApp ? (screen as { map: string }).map : "lotus";
        navigate(`#/app/${SELF_TEAMS[0]}/vs/${opp === SELF_TEAMS[0] ? "96" : opp}/${m}`);
      }
      else if ((k === "[" || k === "]") && (inApp || screen.kind === "mirror")) {
        const team = (screen as { team: string }).team;
        const current = screen.kind === "mirror" ? route.query.get("map") : (screen as { map: string }).map;
        void loadTeam(team).then((t) => {
          const maps = mapsByRounds(t);
          if (maps.length === 0) return;
          const at = Math.max(0, maps.indexOf(current ?? maps[0]));
          const next = maps[(at + (k === "]" ? 1 : maps.length - 1)) % maps.length];
          if (screen.kind === "mirror") setQuery({ map: next });
          else navigate(`#/app/${team}/${next}/${screen.kind}${route.query.toString() ? `?${route.query}` : ""}`);
        });
      } else if ((k === "a" || k === "A" || k === "d" || k === "D") && inApp) {
        setQuery({ side: k.toLowerCase() === "a" ? "attacker" : "defender" });
      } else if (k === " " && (inApp || screen.kind === "mirror")) {
        e.preventDefault();
        setQuery({ play: route.query.get("play") === "1" ? null : "1" });
      } else if ((k === "z" || k === "Z") && (inApp || screen.kind === "mirror")) {
        setQuery({ view: route.query.get("view") === "estimate" ? null : "estimate" });
      } else if (k === "?") {
        setQuery({ help: route.query.get("help") === "1" ? null : "1" });
      } else if (k === "Escape" && route.query.get("help") === "1") {
        setQuery({ help: null });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, route]);
}

function Loading() {
  return (
    <div style={{ padding: "var(--space-5)" }}>
      <Skeleton />
    </div>
  );
}

export default function App() {
  const route = useRoute();
  const screen = resolve(route);
  useShortcuts(screen, route);
  const activeTeamId =
    screen.kind === "utility" || screen.kind === "operator" || screen.kind === "mirror" || screen.kind === "briefing"
      ? screen.team
      : screen.kind === "matchup"
        ? screen.teamB
        : null;
  const shellTeam = useAsync<TeamFile | null>(
    () => (activeTeamId ? loadTeam(activeTeamId) : Promise.resolve(null)),
    activeTeamId ? `shell-team:${activeTeamId}` : "shell-team:none",
  );
  const loadedTeam = shellTeam.status === "ready" ? shellTeam.data : null;

  const teamId =
    screen.kind === "utility" || screen.kind === "operator" || screen.kind === "mirror"
      ? screen.team
      : screen.kind === "matchup"
        ? screen.teamB
        : null;
  const mapName = screen.kind === "utility" || screen.kind === "operator" || screen.kind === "matchup" ? screen.map : null;
  const resolvedMap =
    screen.kind === "mirror"
      ? (screen.map ?? (loadedTeam ? (mapsByRounds(loadedTeam)[0] ?? null) : null))
      : mapName;

  useEffect(() => {
    if (teamId && resolvedMap) {
      setLastTarget(teamId, resolvedMap);
    }
  }, [teamId, resolvedMap]);

  if (screen.kind === "landing") {
    return <LandingView />;
  }
  if (screen.kind === "briefing") {
    return (
      <Shell module={null} teamId={screen.team} map={null} team={loadedTeam} side={null} route={route}>
        <Suspense fallback={<Loading />}>
          <BriefingView teamId={screen.team} />
        </Suspense>
      </Shell>
    );
  }
  if (screen.kind === "print") {
    return (
      <Suspense fallback={<Loading />}>
        <PrintView teamId={screen.team} />
      </Suspense>
    );
  }
  if (screen.kind === "printMatchup") {
    return (
      <Suspense fallback={<Loading />}>
        <PrintMatchupView teamAId={screen.teamA} teamBId={screen.teamB} />
      </Suspense>
    );
  }
  if (screen.kind === "styleguide") {
    return (
      <div className={viewStyles.standalone}>
        <Suspense fallback={<Loading />}>
          <StyleguideView />
        </Suspense>
      </div>
    );
  }
  if (screen.kind === "credits") {
    return (
      <div className={viewStyles.standalone}>
        <Suspense fallback={<Loading />}>
          <CreditsView />
        </Suspense>
      </div>
    );
  }

  const module: Module | null =
    screen.kind === "scout" ||
    screen.kind === "utility" ||
    screen.kind === "operator" ||
    screen.kind === "matchup" ||
    screen.kind === "mirror" ||
    screen.kind === "method"
      ? screen.kind
      : null;
  // The briefing screen returns above. This keeps the screen union exhaustive for the code below.

  let body;
  if (screen.kind === "scout") body = <ScoutSelect />;
  else if (screen.kind === "utility") body = <UtilityView teamId={screen.team} map={screen.map} />;
  else if (screen.kind === "operator") body = <OperatorView teamId={screen.team} map={screen.map} />;
  else if (screen.kind === "matchup") body = <MatchupView teamAId={screen.teamA} teamBId={screen.teamB} map={screen.map} />;
  else if (screen.kind === "mirror") body = <UtilityView teamId={screen.team} map={screen.map} mirror />;
  else if (screen.kind === "method") body = <MethodView />;
  else body = <p className="mono">Nothing at this address. Try the scout select (1).</p>;

  return (
    <Shell
      module={module}
      teamId={teamId}
      map={resolvedMap}
      team={loadedTeam}
      side={route.query.get("side")}
      route={route}
      mirror={screen.kind === "mirror"}
    >
      <Suspense fallback={<Loading />}>{body}</Suspense>
    </Shell>
  );
}

// Used by tests and the navigation helpers.
export { parseHash };
