// Insight engine: templated, ranked findings built only from export counts.
//
// Every insight carries its count, its denominator and a 95% Wilson interval. Ranking uses the
// lower bound of the interval, so a high share on a small denominator ranks below a slightly lower
// share on a large one (effect size and sample size together). Insights under the low-sample line
// are kept and flagged, and they are ranked after the others.
//
// Anti-strat items are options to test, never guarantees. Each one names the reason it may not hold.
import type { MapBody, MapsFile, RoundRef, Side, TeamFile } from "./data.ts";
import { bodyForPatch, playerLabel, siteLabel, siteNameForKey } from "./selectors.ts";
import { wilsonInterval } from "./stats.ts";

export type InsightKind =
  | "utility"
  | "timing"
  | "concentration"
  | "operator"
  | "op_impact"
  | "hold"
  | "handoff"
  | "site_skew"
  | "avoided";

export interface Insight {
  id: string;
  kind: InsightKind;
  map: string;
  side: Side;
  headline: string;
  count: number;
  of: number;
  share: number;
  wilson: [number, number];
  /** Wilson lower bound of the share: the ranking key. */
  score: number;
  lowSample: boolean;
  caveat: string;
  /** Anti-strat only: a suggestion to test in practice, phrased as an option. */
  option?: string;
  /** Where the numbers come from in the export. */
  source: string;
  /** Optional compact VOD round references ({series_id, game_number, round_number}), config-gated. */
  roundRefs?: RoundRef[];
}

const SIDE_WORD: Record<Side, string> = { attacker: "attack", defender: "defense" };
const CLASS_WORD: Record<string, string> = {
  placeable: "placeable",
  recon: "recon",
  smoke: "smoke",
  flash: "flash",
};
const WINDOW_WORD: Record<string, string> = {
  "pre-round": "buy phase",
  "0-20s": "0 to 20 s",
  "20-40s": "20 to 40 s",
  "40s+": "40 s and later",
};

function build(
  base: Omit<Insight, "share" | "wilson" | "score" | "lowSample">,
  minN: number,
): Insight | null {
  if (base.of <= 0 || base.count < 0 || base.count > base.of) return null;
  const wilson = wilsonInterval(base.count, base.of);
  return {
    ...base,
    share: base.count / base.of,
    wilson: [wilson[0], wilson[1]],
    score: wilson[0],
    lowSample: base.of < minN,
  };
}

/** Pattern counts per window and cell for one map and side, all agents, one class. */
function classCounts(body: MapBody, side: Side, cls: string): { byWindow: Record<string, number>; cells: Map<number, number> } {
  const byWindow: Record<string, number> = {};
  const cells = new Map<number, number>();
  for (const [key, entries] of Object.entries(body.grids)) {
    const [s, , c, w] = key.split("|");
    if (s !== side || c !== cls) continue;
    for (const [cell, n] of entries) {
      byWindow[w] = (byWindow[w] ?? 0) + n;
      cells.set(cell, (cells.get(cell) ?? 0) + n);
    }
  }
  return { byWindow, cells };
}

/** Insights for one team. `minN` is the low-sample line (index.json, 8 rounds by default). */
export function generateInsights(team: TeamFile, maps: MapsFile, minN: number): Insight[] {
  const out: Insight[] = [];
  const prefix = team.team_id;
  for (const [map, body] of Object.entries(team.maps)) {
    const geo = maps[map];
    for (const side of ["attacker", "defender"] as Side[]) {
      const rounds = body.rounds[side];
      if (rounds <= 0) continue;
      const sideWord = SIDE_WORD[side];

      // Utility: who places which class, in how many complete rounds.
      for (const row of body.utility) {
        if (row.side !== side || row.rounds_with === 0 || !(row.class in CLASS_WORD)) continue;
        const item = build(
          {
            id: `utility|${prefix}|${map}|${side}|${row.agent}|${row.class}`,
            kind: "utility",
            map,
            side,
            headline: `${row.agent} places ${CLASS_WORD[row.class]} utility in ${row.rounds_with} of ${row.rounds_available} ${sideWord} rounds on ${map}.`,
            count: row.rounds_with,
            of: row.rounds_available,
            caveat: "One player's habit on one map. Check the next rounds before planning around it.",
            source: `teams/${prefix}.json maps.${map}.utility`,
            roundRefs: body.round_refs?.[`utility|${side}|${row.agent}|${row.class}`],
          },
          minN,
        );
        if (item) out.push(item);
      }

      // Timing: how much of the class is set before the live round starts.
      const placeable = classCounts(body, side, "placeable");
      const totalPlaceable = Object.values(placeable.byWindow).reduce((s, n) => s + n, 0);
      const buyPhase = placeable.byWindow["pre-round"] ?? 0;
      const timingStat = body.timing_stats?.[`${side}|placeable`];
      if (totalPlaceable > 0) {
        const medianText =
          timingStat?.median !== null && timingStat?.median !== undefined
            ? ` Median cast time: ${timingStat.median} s from live start (IQR ${timingStat.p25} s to ${timingStat.p75} s).`
            : "";
        const timing = build(
          {
            id: `timing|${prefix}|${map}|${side}`,
            kind: "timing",
            map,
            side,
            headline: `${buyPhase} of ${totalPlaceable} placeable casts on ${map} ${sideWord} are set in the ${WINDOW_WORD["pre-round"]}.`,
            count: buyPhase,
            of: totalPlaceable,
            caveat: `Buy-phase placement follows the economy. A round with a different buy changes it.${medianText}`,
            option: "Expect utility before the live start. Hold the first 20 seconds for information before committing into the area it covers.",
            source: `teams/${prefix}.json maps.${map}.grids (placeable, by window)`,
            roundRefs: body.round_refs?.[`timing|${side}`],
          },
          minN,
        );
        if (timing) out.push(timing);

        // Concentration: how much of the class lands in one grid cell.
        let hottest = 0;
        for (const n of placeable.cells.values()) {
          if (n > hottest) {
            hottest = n;
          }
        }
        const concentration = build(
          {
            id: `concentration|${prefix}|${map}|${side}`,
            kind: "concentration",
            map,
            side,
            headline: `${hottest} of ${totalPlaceable} placeable casts on ${map} ${sideWord} land in one grid cell.`,
            count: hottest,
            of: totalPlaceable,
            caveat: "One cell can reflect one player's habit, not the team's. A cell covers a small area of the map.",
            option: "Scout the hottest cell before entering the area it covers. This is a sightline check, not a lineup.",
            source: `teams/${prefix}.json maps.${map}.grids (placeable, summed over windows)`,
          },
          minN,
        );
        if (concentration && concentration.share >= 0.2) out.push(concentration);
      }

      // Operator: how often the team buys it on this side, plus mid-round handoff pickup targets.
      const op = body.operator[side];
      if (op && op.rounds > 0 && op.bought > 0) {
        const item = build(
          {
            id: `operator|${prefix}|${map}|${side}`,
            kind: "operator",
            map,
            side,
            headline: `Operator bought in ${op.bought} of ${op.rounds} ${sideWord} rounds on ${map}.`,
            count: op.bought,
            of: op.rounds,
            caveat: "Buy rate depends on the economy and on which rounds were sampled.",
            option: "If the Operator holder is known, check the rounds where they bought it before reading the first contact.",
            source: `teams/${prefix}.json maps.${map}.operator.${side}`,
            roundRefs: body.round_refs?.[`operator|${side}`],
          },
          minN,
        );
        if (item) out.push(item);

        const topTarget = op.handoff_targets?.[0];
        if (op.handoffs_in_round > 0 && topTarget && topTarget.count > 0 && topTarget.count <= op.handoffs_in_round) {
          const handle = playerLabel(team, topTarget.player);
          const label = handle !== topTarget.player ? `${handle} (player ${topTarget.player})` : `player ${topTarget.player}`;
          const handoff = build(
            {
              id: `handoff|${prefix}|${map}|${side}|${topTarget.player}|${topTarget.agent}`,
              kind: "handoff",
              map,
              side,
              headline: `When the Operator changes hands mid-round on ${map} ${sideWord}, ${topTarget.agent} (${label}) picks it up in ${topTarget.count} of ${op.handoffs_in_round} handoffs.`,
              count: topTarget.count,
              of: op.handoffs_in_round,
              caveat: "Counts mid-round pickups by another teammate after a drop or death; small handoff counts vary by round survival.",
              source: `teams/${prefix}.json maps.${map}.operator.${side}.handoff_targets`,
            },
            minN,
          );
          if (handoff) out.push(handoff);
        }

        // Operator win impact: when Op rounds clear sample threshold and buy rate >= 20%.
        const impact = body.operator_impact?.[side];
        if (impact && op.buy_rate >= 0.2 && impact.with_op_rounds >= minN) {
          const opWin = build(
            {
              id: `op_impact|${prefix}|${map}|${side}`,
              kind: "op_impact",
              map,
              side,
              headline: `On ${map} ${sideWord}, the team wins ${impact.with_op_wins} of ${impact.with_op_rounds} rounds when holding an Operator.`,
              count: impact.with_op_wins,
              of: impact.with_op_rounds,
              caveat: "Operator buys correlate with full-buy economy rounds; compare against their full-buy win rate before attributing causation.",
              option: "Track their Operator buyer's economy after lost gun rounds; force or rush fast timings on eco/half rounds to deny early rifles into Op.",
              source: `teams/${prefix}.json maps.${map}.operator_impact.${side}`,
            },
            minN,
          );
          if (opWin) out.push(opWin);
        }
      }

      // Attack plant-site preference skew.
      if (side === "attacker" && body.plant_sites && body.plant_sites.length > 1) {
        const totalPlants = body.plant_sites.reduce((s, p) => s + p.plants, 0);
        const topSite = [...body.plant_sites].sort((a, b) => b.plants - a.plants)[0];
        if (totalPlants >= minN && topSite && topSite.plants / totalPlants >= 0.5) {
          const siteText = siteNameForKey(geo, topSite.site);
          const skew = build(
            {
              id: `site_skew|${prefix}|${map}|${side}|${topSite.site}`,
              kind: "site_skew",
              map,
              side,
              headline: `On ${map} attack, ${topSite.plants} of ${totalPlants} bomb plants land on ${siteText}.`,
              count: topSite.plants,
              of: totalPlants,
              caveat: "Plant counts reflect rounds that reached a plant; fast retakes or defense holds elsewhere are not counted here.",
              option: `Expect heavy ${siteText} pressure on ${map}; test anchoring an extra info or stall piece toward ${siteText} approaches.`,
              source: `teams/${prefix}.json maps.${map}.plant_sites`,
            },
            minN,
          );
          if (skew) out.push(skew);
        }
      }

      // Operator hold modes: forward vs passive angle share by time window on defense.
      if (side === "defender") {
        for (const w of ["0-20s", "20-40s", "40s+"] as const) {
          const mode = body.hold_mode[w];
          if (!mode || mode.samples <= 0) continue;
          const forwardShare = mode.forward / mode.samples;
          const isForward = forwardShare >= 0.35;
          const hold = build(
            {
              id: `hold|${prefix}|${map}|${side}|${w}`,
              kind: "hold",
              map,
              side,
              headline: isForward
                ? `Defender Operator holds forward angles in ${mode.forward} of ${mode.samples} position samples (${WINDOW_WORD[w]}) on ${map}.`
                : `Defender Operator plays passive angles in ${mode.passive} of ${mode.samples} position samples (${WINDOW_WORD[w]}) on ${map}.`,
              count: isForward ? mode.forward : mode.passive,
              of: mode.samples,
              caveat: "Hold denominators are event position samples (not rounds) from rounds with a bomb plant.",
              option: isForward
                ? `Expect forward Operator contact in ${WINDOW_WORD[w]}; clear or smoke off forward sightlines before committing.`
                : `Operator tends to hold deep in ${WINDOW_WORD[w]}; take outer map space cleanly before hitting site.`,
              source: `teams/${prefix}.json maps.${map}.hold_mode.${w}`,
            },
            minN,
          );
          if (hold) out.push(hold);
        }
      }

      // Avoided cells: labelled site cells on this side with no casts at all.
      if (side === "defender" && geo?.zones && geo.sites.length > 0) {
        const labels = geo.zones.labels;
        // Every cell with a cast from this side, in any class, window or agent.
        const seen = new Set<number>();
        for (const [key, entries] of Object.entries(body.grids)) {
          if (!key.startsWith(`${side}|`)) continue;
          for (const [cell] of entries) seen.add(cell);
        }
        for (const site of geo.sites) {
          const want = [`site-${site.number} near`, `site-${site.number} mid`];
          let labelled = 0;
          let empty = 0;
          labels.forEach((label, cell) => {
            if (!want.includes(label)) return;
            labelled += 1;
            if (!seen.has(cell)) empty += 1;
          });
          const item = build(
            {
              id: `avoided|${prefix}|${map}|${side}|site-${site.number}`,
              kind: "avoided",
              map,
              side,
              headline: `No ${sideWord} casts in ${empty} of ${labelled} near or mid cells around ${siteLabel(site)} on ${map}.`,
              count: empty,
              of: labelled,
              caveat: "A missing cast can mean the cell is unused, or that no sample reached it. Check the coverage line first.",
              option: "The cells they leave empty are where a lower-density route can be tested in practice. Check it before committing to it.",
              source: `teams/${prefix}.json maps.${map}.grids; maps.json zones`,
            },
            minN,
          );
          if (item && labelled >= minN && item.share >= 0.3) out.push(item);
        }
      }
    }
  }
  return dedupe(rank(out));
}

/** Generate insights scoped to a specific patch (or all patches when `patch === "all"`). */
export function generateInsightsForPatch(
  team: TeamFile,
  maps: MapsFile,
  minN: number,
  patch: string | "all",
): Insight[] {
  if (patch === "all") return generateInsights(team, maps, minN);
  const patchedMaps: Record<string, MapBody> = {};
  for (const mapName of Object.keys(team.maps)) {
    const pBody = bodyForPatch(team, mapName, "all", patch, minN);
    if (pBody && pBody.rounds.attacker + pBody.rounds.defender > 0) {
      patchedMaps[mapName] = pBody;
    }
  }
  return generateInsights({ ...team, maps: patchedMaps }, maps, minN);
}

/** Remove duplicate insights sharing the same id or identical scoped claim. */
export function dedupe(items: Insight[]): Insight[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.kind}|${item.map}|${item.side}|${item.headline}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Rank: sampled insights first, by the interval lower bound; low-sample insights after them. */
export function rank(items: Insight[]): Insight[] {
  return [...items].sort((a, b) => {
    if (a.lowSample !== b.lowSample) return a.lowSample ? 1 : -1;
    if (b.score !== a.score) return b.score - a.score;
    return a.id.localeCompare(b.id);
  });
}
