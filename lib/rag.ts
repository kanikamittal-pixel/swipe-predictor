import { promises as fs } from "fs";
import path from "path";
import { listCorpusFiles, readData } from "./store";
import type { CorpusDrama, Evidence } from "./types";

// Retrieval over historical micro-drama beats (script text + YouTube retention).
// BM25 keeps this dependency-free and explainable; swap `search` for an embedding
// index once the real corpus is loaded, the rest of the pipeline stays the same.

type Doc = { key: string; drama: CorpusDrama; beatIndex: number; tokens: string[] };

const STOP = new Set(
  "a an the and or but of to in on at for with is are was were be been it its this that he she they his her their him them i you we my your our as by from up out so then than into over about not no yes do does did has have had will would can could just".split(
    " ",
  ),
);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9ऀ-ॿ\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

type Pos = "open" | "middle" | "end";
let cache: {
  docs: Doc[];
  df: Map<string, number>;
  avgLen: number;
  isSample: boolean;
  dramas: CorpusDrama[];
  medianRate: Record<Pos, number>;
} | null = null;

const posOf = (i: number, n: number): Pos => (i === 0 ? "open" : i === n - 1 ? "end" : "middle");

function dropRate(drama: CorpusDrama, i: number) {
  const b = drama.beats[i];
  const prev = i === 0 ? 1 : drama.beats[i - 1].retention;
  return Math.max(0, prev - b.retention) / Math.max(1, b.end - b.start);
}

const median = (xs: number[]) => {
  if (!xs.length) return 0.006;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

let cacheKey = "";

export async function loadCorpus() {
  const files = await listCorpusFiles();
  // Rebuild when a corpus file is added or rewritten (e.g. by `scripts/transcripts.py corpus`).
  const key = (await Promise.all(files.map(async (f) => `${f}@${(await fs.stat(path.join(process.cwd(), "data", f)).catch(() => null))?.mtimeMs}`))).join("|");
  if (cache && key === cacheKey) return cache;
  cacheKey = key;
  const sets = await Promise.all(
    files.map((f) => readData<{ sample?: boolean; dramas: CorpusDrama[] }>(f, { dramas: [] })),
  );
  const real = sets.filter((s) => !s.sample);
  const use = real.length ? real : sets;
  const isSample = real.length === 0;
  const dramas = use.flatMap((s) => s.dramas.map((d) => ({ ...d, sample: !!s.sample })));

  const docs: Doc[] = [];
  for (const drama of dramas) {
    drama.beats.forEach((b, i) => {
      docs.push({ key: `${drama.id}:${i}`, drama, beatIndex: i, tokens: tokenize(`${b.text} ${b.tags.join(" ")}`) });
    });
  }
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d.tokens)) df.set(t, (df.get(t) ?? 0) + 1);
  const avgLen = docs.reduce((s, d) => s + d.tokens.length, 0) / Math.max(docs.length, 1);
  // "Held viewers" is judged against beats in the same position: openers always shed the most.
  const rates: Record<Pos, number[]> = { open: [], middle: [], end: [] };
  for (const d of docs) rates[posOf(d.beatIndex, d.drama.beats.length)].push(dropRate(d.drama, d.beatIndex));
  const medianRate = { open: median(rates.open), middle: median(rates.middle), end: median(rates.end) };
  cache = { docs, df, avgLen, isSample, dramas, medianRate };
  return cache;
}

// Beats tagged with these are never offered as models to copy, even if their drop was small.
const WEAK_TAGS = new Set(["weak-ending", "slow-open", "exposition", "monologue", "flat", "repetition", "routine", "character-overload", "resolved-ending", "recap"]);

export function youtubeUrl(videoId: string, start: number) {
  return `https://www.youtube.com/watch?v=${videoId}&t=${Math.max(0, Math.floor(start))}s`;
}

function toEvidence(doc: Doc, score: number, medianRate: Record<Pos, number>): Evidence {
  const b = doc.drama.beats[doc.beatIndex];
  const prev = doc.beatIndex === 0 ? 1 : doc.drama.beats[doc.beatIndex - 1].retention;
  const drop = Math.max(0, prev - b.retention);
  // "Retained" = drops no faster than the median beat at the same position, and isn't a known weak pattern.
  const pos = posOf(doc.beatIndex, doc.drama.beats.length);
  const retained = dropRate(doc.drama, doc.beatIndex) <= medianRate[pos] && !b.tags.some((t) => WEAK_TAGS.has(t));
  return {
    key: doc.key,
    dramaId: doc.drama.id,
    title: doc.drama.title,
    channel: doc.drama.channel,
    url: youtubeUrl(doc.drama.videoId, b.start),
    start: b.start,
    end: b.end,
    text: b.text,
    tags: b.tags,
    drop,
    retained,
    score,
    sample: !!doc.drama.sample,
  };
}

/** BM25 search. `position` nudges toward beats at a similar place in the episode (opening vs. ending). */
export async function search(query: string, opts: { k?: number; position?: "open" | "middle" | "end" } = {}) {
  const { docs, df, avgLen, medianRate } = await loadCorpus();
  const q = tokenize(query);
  const N = docs.length;
  const k1 = 1.4;
  const bParam = 0.75;
  const scored = docs.map((d) => {
    let s = 0;
    const len = d.tokens.length;
    for (const term of new Set(q)) {
      const f = d.tokens.filter((t) => t === term).length;
      if (!f) continue;
      const n = df.get(term) ?? 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - bParam + (bParam * len) / avgLen)));
    }
    if (opts.position && posOf(d.beatIndex, d.drama.beats.length) === opts.position) s += 0.8;
    return { d, s };
  });
  return scored
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, opts.k ?? 6)
    .map((x) => toEvidence(x.d, x.s, medianRate));
}

/** Well-retained beats carrying a given tag, e.g. strong cold opens, to suggest as models. */
export async function exemplarsByTag(tags: string[], k = 2): Promise<Evidence[]> {
  const { docs, medianRate } = await loadCorpus();
  return docs
    .filter((d) => d.drama.beats[d.beatIndex].tags.some((t) => tags.includes(t)))
    .map((d) => ({ e: toEvidence(d, 1, medianRate), rate: dropRate(d.drama, d.beatIndex) }))
    .filter((x) => x.e.retained)
    .sort((a, b) => a.rate - b.rate)
    .slice(0, k)
    .map((x) => x.e);
}
