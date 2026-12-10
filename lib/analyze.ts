import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod/v4";
import { beatSignals, scoreBeat, severityOf, type Rubric, type Signal } from "./heuristics";
import { exemplarsByTag, loadCorpus, search } from "./rag";
import { segmentScript } from "./script";
import { readData } from "./store";
import type { AnalysisResult, BeatAnalysis, Evidence, ScriptBeat } from "./types";

const MODEL = "claude-opus-5-5";

export function claudeClient(): Anthropic | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  // Explicit base URL so a shell-level ANTHROPIC_BASE_URL (e.g. a dev tool's proxy) is never picked up.
  return new Anthropic({ apiKey, baseURL: process.env.SWIPE_ANTHROPIC_BASE_URL || "https://api.anthropic.com" });
}

type Prepared = {
  beat: ScriptBeat;
  signals: Signal[];
  neighbors: Evidence[];
  exemplars: Evidence[];
  heuristicRisk: number;
};

async function prepare(script: string, rubric: Rubric): Promise<Prepared[]> {
  const beats = segmentScript(script);
  const seen = new Set<string>();
  return Promise.all(
    beats.map(async (beat) => {
      const signals = beatSignals(beat, beats.length, rubric, seen);
      const position = beat.index === 0 ? "open" : beat.index === beats.length - 1 ? "end" : "middle";
      const neighbors = await search(beat.text, { k: 6, position });
      const tags = [...new Set(signals.flatMap((s) => s.exemplarTags))];
      const byTag = tags.length ? await exemplarsByTag(tags, 3) : [];
      const exemplars = dedupe([...byTag, ...neighbors.filter((n) => n.retained)]).slice(0, 3);
      return { beat, signals, neighbors, exemplars, heuristicRisk: scoreBeat(beat, signals, neighbors) };
    }),
  );
}

function dedupe(list: Evidence[]) {
  const seen = new Set<string>();
  return list.filter((e) => (seen.has(e.key) ? false : (seen.add(e.key), true)));
}

function buildCurve(beats: { start: number; end: number; risk: number }[]) {
  // Convert per-beat swipe risk into a predicted audience-retention curve.
  let r = 1;
  const curve = [{ t: 0, retention: 1 }];
  for (const b of beats) {
    const seconds = Math.max(1, b.end - b.start);
    const perSec = 0.0025 + (b.risk / 100) * 0.016; // risk 0 → ~0.25%/s leak, risk 100 → ~1.85%/s
    r = r * Math.pow(1 - perSec, seconds);
    curve.push({ t: b.end, retention: Math.round(r * 1000) / 1000 });
  }
  return curve;
}

function heuristicResult(prepared: Prepared[]): Omit<AnalysisResult, "title" | "rubricVersion" | "corpusIsSample" | "createdAt"> {
  const beats: BeatAnalysis[] = prepared.map((p) => {
    const issues = p.signals.filter((s) => s.delta > 0);
    const warnings = p.neighbors.filter((n) => !n.retained).slice(0, 2);
    const reasons = issues.map((s) => s.reason);
    if (warnings.length && p.heuristicRisk >= 38)
      reasons.push(`Similar historical beats lost ${Math.round(warnings[0].drop * 100)}% of viewers ("${warnings[0].title}").`);
    return {
      ...p.beat,
      risk: p.heuristicRisk,
      severity: severityOf(p.heuristicRisk),
      reasons: reasons.length ? reasons : ["No rubric red flags; similar beats held viewers."],
      fixes: issues.map((s) => s.fix).filter(Boolean),
      criteria: issues.map((s) => s.criterion),
      examples: p.heuristicRisk >= 38 ? p.exemplars : p.exemplars.slice(0, 1),
      warnings,
    };
  });
  const curve = buildCurve(beats);
  const worst = [...beats].sort((a, b) => b.risk - a.risk).slice(0, 3).filter((b) => b.risk >= 38);
  return {
    mode: "heuristic",
    modelNote: "Heuristic mode: rubric rules + BM25 retrieval. Add ANTHROPIC_API_KEY for Claude-written diagnoses.",
    durationSec: beats.at(-1)?.end ?? 0,
    predictedCompletion: curve.at(-1)?.retention ?? 1,
    curve,
    beats,
    summary: worst.length
      ? `Biggest swipe risks at ${worst.map((b) => `${b.start}s`).join(", ")}: ${worst.map((b) => b.criteria[0] ?? "flat beat").join(", ")}.`
      : "No major swipe points detected against the current rubric.",
    topFixes: [...new Set(worst.flatMap((b) => b.fixes))].slice(0, 4),
  };
}

const ClaudeSchema = z.object({
  summary: z.string(),
  top_fixes: z.array(z.string()),
  beats: z.array(
    z.object({
      index: z.number().int(),
      risk: z.number().int(),
      reasons: z.array(z.string()),
      fixes: z.array(z.string()),
      criteria: z.array(z.string()),
      example_keys: z.array(z.string()),
    }),
  ),
});

const SYSTEM = `You are a retention analyst for vertical micro-dramas (60–120s episodes on YouTube Shorts / apps), working for Magicroll AI.
Given a script split into timed beats, you predict where viewers will swipe away BEFORE the episode is produced, explain why, and propose concrete script fixes.

Ground every judgement in two sources supplied in the request:
1. The scoring rubric (criteria ids, weights, descriptions).
2. Retrieved evidence: beats from historical micro-dramas with measured YouTube retention. "drop" is the share of starting viewers lost during that beat.

Rules:
- risk is 0–100: the chance this beat is where a viewer swipes away. Calibrate against the evidence drops and the heuristic_risk given; move away from heuristic_risk only with a reason.
- reasons: 1–3 short, specific sentences tied to lines in the beat. Name the rubric criterion in plain words.
- fixes: 1–3 concrete rewrites a writer can apply today (what to cut, move, or add). Quote or paraphrase the line to change.
- criteria: rubric criterion ids implicated.
- example_keys: up to 2 keys from that beat's "candidates" list whose pattern the writer should copy. Use only keys listed for that beat; never invent keys.
- summary: 2 sentences on the episode's overall retention shape.
- top_fixes: the 3 changes with the biggest expected retention gain, highest first.
Return one entry per beat index.`;

async function claudeResult(prepared: Prepared[], rubric: Rubric, title: string) {
  const client = claudeClient();
  if (!client) return null;
  const payload = {
    title,
    rubric,
    beats: prepared.map((p) => ({
      index: p.beat.index,
      time: `${p.beat.start}-${p.beat.end}s`,
      heading: p.beat.heading,
      text: p.beat.text,
      heuristic_risk: p.heuristicRisk,
      heuristic_flags: p.signals.filter((s) => s.delta > 0).map((s) => s.reason),
      evidence: p.neighbors.slice(0, 4).map((e) => ({ title: e.title, at: `${e.start}s`, text: e.text, drop: Math.round(e.drop * 1000) / 1000, tags: e.tags })),
      candidates: p.exemplars.map((e) => ({ key: e.key, title: e.title, text: e.text, tags: e.tags })),
    })),
  };

  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(ClaudeSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: JSON.stringify(payload) }],
  });
  if (response.stop_reason === "refusal" || !response.parsed_output) return null;
  return { out: response.parsed_output, model: response.model };
}

export async function analyzeScript(script: string, title = "Untitled episode"): Promise<AnalysisResult> {
  const rubric = await readData<Rubric>("rubric.json", { version: "none", criteria: [] });
  const { isSample } = await loadCorpus();
  const prepared = await prepare(script, rubric);
  const base = { title, rubricVersion: rubric.version, corpusIsSample: isSample, createdAt: new Date().toISOString() };
  const heuristic = heuristicResult(prepared);

  let claude: Awaited<ReturnType<typeof claudeResult>> = null;
  let claudeError: string | undefined;
  try {
    claude = await claudeResult(prepared, rubric, title);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) claudeError = "Claude key rejected";
    else if (err instanceof Anthropic.RateLimitError) claudeError = "Claude rate-limited";
    else if (err instanceof Anthropic.APIError) claudeError = `Claude API error ${err.status}`;
    else claudeError = "Claude call failed";
    console.error("[analyze]", err);
  }
  if (!claude) return { ...heuristic, ...base, modelNote: claudeError ? `${claudeError}; showing heuristic analysis.` : heuristic.modelNote };

  const byIndex = new Map(claude.out.beats.map((b) => [b.index, b]));
  const beats: BeatAnalysis[] = prepared.map((p, i) => {
    const c = byIndex.get(p.beat.index);
    const h = heuristic.beats[i];
    if (!c) return h;
    const allowed = new Map(p.exemplars.map((e) => [e.key, e]));
    const picked = c.example_keys.map((k) => allowed.get(k)).filter((e): e is Evidence => !!e);
    const risk = Math.max(0, Math.min(100, c.risk));
    return {
      ...p.beat,
      risk,
      severity: severityOf(risk),
      reasons: c.reasons,
      fixes: c.fixes,
      criteria: c.criteria,
      examples: picked.length ? picked : h.examples,
      warnings: h.warnings,
    };
  });
  const curve = buildCurve(beats);
  return {
    ...base,
    mode: "claude",
    modelNote: `Diagnosed by ${claude.model} over rubric + retrieved evidence.`,
    durationSec: beats.at(-1)?.end ?? 0,
    predictedCompletion: curve.at(-1)?.retention ?? 1,
    curve,
    beats,
    summary: claude.out.summary,
    topFixes: claude.out.top_fixes,
  };
}
