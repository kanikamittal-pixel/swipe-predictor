import type { Evidence, ScriptBeat } from "./types";

// Rubric-driven heuristic scorer. Runs on every analysis: it is the whole answer in
// heuristic mode, and the "signals" it produces are handed to Claude in Claude mode.

export type Rubric = {
  version: string;
  criteria: {
    id: string;
    name: string;
    weight: number;
    description: string;
    signals_good?: string[];
    signals_bad?: string[];
    max_beat_seconds?: number;
    max_new_characters_per_beat?: number;
  }[];
};

export type Signal = { criterion: string; delta: number; reason: string; fix: string; exemplarTags: string[] };

const has = (text: string, words: string[] = []) => {
  const t = text.toLowerCase();
  return words.filter((w) => t.includes(w.toLowerCase()));
};

function namedSpeakers(text: string): string[] {
  const names = new Set<string>();
  for (const m of text.matchAll(/^\s*([A-Z][A-Za-z]{2,15})(?:\s*\(.*?\))?\s*:/gm)) names.add(m[1]);
  return [...names];
}

export function beatSignals(beat: ScriptBeat, total: number, rubric: Rubric, seenSpeakers: Set<string>): Signal[] {
  const c = Object.fromEntries(rubric.criteria.map((x) => [x.id, x]));
  const text = beat.text;
  const dur = beat.end - beat.start;
  const isFirst = beat.index === 0;
  const isLast = beat.index === total - 1;
  const out: Signal[] = [];

  if (isFirst && c.hook) {
    const good = has(text, c.hook.signals_good);
    const bad = has(text, c.hook.signals_bad);
    if (bad.length || good.length === 0) {
      out.push({
        criterion: "hook",
        delta: 32,
        reason: bad.length
          ? `Opens with setup ("${bad[0]}") instead of conflict — the first 3 seconds decide the swipe.`
          : "No conflict, shock or open question in the opening beat.",
        fix: "Cold-open on the most dramatic moment of the episode (slap, accusation, reveal) and backfill context later.",
        exemplarTags: ["cold-open"],
      });
    } else {
      out.push({ criterion: "hook", delta: -10, reason: "Strong hook signals in the opening.", fix: "", exemplarTags: [] });
    }
  }

  if (c.exposition) {
    const bad = has(text, c.exposition.signals_bad);
    const words = text.split(/\s+/).length;
    const longLine = text.split("\n").some((l) => l.split(/\s+/).length > 30);
    if (bad.length || (longLine && words > 45)) {
      out.push({
        criterion: "exposition",
        delta: 22,
        reason: bad.length
          ? `Exposition cue ("${bad[0]}") — viewers swipe when the story stops to explain itself.`
          : "A long uninterrupted speech; micro-drama viewers drop during monologues.",
        fix: "Cut the explanation to one line, or reveal it through an action/prop (a letter, a photo, a phone screen).",
        exemplarTags: ["flash", "clue", "reveal"],
      });
    }
  }

  if (c.pacing) {
    const max = c.pacing.max_beat_seconds ?? 15;
    if (dur > max) {
      out.push({
        criterion: "pacing",
        delta: Math.min(25, 8 + (dur - max) * 1.2),
        reason: `Beat runs ~${Math.round(dur)}s with no turn (ceiling ~${max}s).`,
        fix: `Split it, or insert a turn (interruption, new info, power shift) every ${max}s.`,
        exemplarTags: ["twist", "escalation"],
      });
    }
  }

  if (!isFirst && !isLast && c.escalation) {
    const good = has(text, c.escalation.signals_good);
    const bad = has(text, c.escalation.signals_bad);
    if (bad.length || (good.length === 0 && !/[!?]/.test(text))) {
      out.push({
        criterion: "escalation",
        delta: bad.length ? 18 : 12,
        reason: bad.length ? `Transitional beat ("${bad[0]}") with no new stakes.` : "Nothing changes in this beat — stakes stay flat.",
        fix: "Give the beat a turn: a reveal, a threat, or a reversal of who holds power.",
        exemplarTags: ["escalation", "twist", "power-shift"],
      });
    } else if (good.length) {
      out.push({ criterion: "escalation", delta: -6, reason: "Escalation present.", fix: "", exemplarTags: [] });
    }
  }

  if (c.clarity) {
    const speakers = namedSpeakers(text);
    const fresh = speakers.filter((s) => !seenSpeakers.has(s));
    fresh.forEach((s) => seenSpeakers.add(s));
    const max = c.clarity.max_new_characters_per_beat ?? 2;
    if (fresh.length > max) {
      out.push({
        criterion: "clarity",
        delta: 22,
        reason: `${fresh.length} new speaking characters introduced at once (${fresh.join(", ")}).`,
        fix: "Introduce at most two new faces per beat; let the rest be reaction shots until they matter.",
        exemplarTags: ["character-overload"],
      });
    }
  }

  if (c.payoff && beat.index >= 1) {
    const good = has(text, c.payoff.signals_good);
    if (good.length) out.push({ criterion: "payoff", delta: -8, reason: "Payoff / face-slap moment.", fix: "", exemplarTags: [] });
  }

  if (isLast && c.cliffhanger) {
    const good = has(text, c.cliffhanger.signals_good);
    const resolved = /happy ending|everyone (apologi[sz]es|smiles|laughs)|the end\b/i.test(text);
    if (resolved || good.length === 0) {
      out.push({
        criterion: "cliffhanger",
        delta: 26,
        reason: resolved ? "Episode resolves its conflict — nothing pulls the viewer into the next episode." : "Ending has no open question.",
        fix: "End on an unanswered question: a door opening, a phone ringing, a line like 'Who told you that?'. Freeze before the answer.",
        exemplarTags: ["cliffhanger"],
      });
    } else {
      out.push({ criterion: "cliffhanger", delta: -8, reason: "Ends on an open question.", fix: "", exemplarTags: [] });
    }
  }

  return out;
}

/** Combine rubric signals with what similar historical beats did. */
export function scoreBeat(beat: ScriptBeat, signals: Signal[], neighbors: Evidence[]) {
  // Baseline: viewers leak a little every second regardless of content.
  let risk = 18 + Math.min(10, (beat.end - beat.start) * 0.4);
  for (const s of signals) risk += s.delta;

  // Evidence from history: weighted average drop-per-second of the most similar beats.
  const top = neighbors.slice(0, 4);
  if (top.length) {
    const wSum = top.reduce((s, e) => s + e.score, 0);
    const dropRate = top.reduce((s, e) => s + (e.drop / Math.max(1, e.end - e.start)) * e.score, 0) / wSum;
    // 0.006/s ~ healthy, 0.012/s+ ~ leaking
    risk += (dropRate - 0.008) * 2500;
  }
  return Math.round(Math.max(3, Math.min(97, risk)));
}

export const severityOf = (risk: number): "low" | "medium" | "high" => (risk >= 60 ? "high" : risk >= 38 ? "medium" : "low");
