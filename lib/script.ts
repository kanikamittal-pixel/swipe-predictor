import type { ScriptBeat } from "./types";

// Split a micro-drama script into beats and estimate on-screen timing.
// Scene headings (INT./EXT., SCENE 3, [Beat], ###) start a new beat; otherwise blank-line
// paragraphs; long blocks are chunked so no beat runs far past the pacing ceiling.

const HEADING = /^\s*(INT\.|EXT\.|INT\/EXT|SCENE\b|BEAT\b|CUT TO|\[.*\]|#{1,3}\s)/i;
const DIALOGUE = /^\s*[A-Z][A-Z .'-]{1,30}(\(.*\))?\s*[:\n]/;

const WORDS_PER_SEC_DIALOGUE = 2.6; // brisk Hindi/English delivery
const WORDS_PER_SEC_ACTION = 3.5; // action lines read faster than they play, so treat as ~1 shot per sentence
const MIN_BEAT_SEC = 2;

function estimateSeconds(text: string): number {
  let secs = 0;
  for (const line of text.split(/\n+/)) {
    const words = line.trim().split(/\s+/).filter(Boolean).length;
    if (!words) continue;
    if (DIALOGUE.test(line) || /["“”]/.test(line)) secs += words / WORDS_PER_SEC_DIALOGUE;
    else secs += Math.max(1.2, words / WORDS_PER_SEC_ACTION);
  }
  return Math.max(MIN_BEAT_SEC, Math.round(secs * 10) / 10);
}

export function segmentScript(raw: string, maxWords = 70): ScriptBeat[] {
  const text = raw.replace(/\r/g, "").trim();
  if (!text) return [];
  const lines = text.split("\n");
  const blocks: { heading?: string; body: string[] }[] = [];
  let cur: { heading?: string; body: string[] } = { body: [] };
  const hasHeadings = lines.some((l) => HEADING.test(l));

  for (const line of lines) {
    if (hasHeadings && HEADING.test(line)) {
      if (cur.body.join("").trim() || cur.heading) blocks.push(cur);
      cur = { heading: line.trim(), body: [] };
    } else if (!hasHeadings && !line.trim()) {
      if (cur.body.join("").trim()) blocks.push(cur);
      cur = { body: [] };
    } else {
      cur.body.push(line);
    }
  }
  if (cur.body.join("").trim() || cur.heading) blocks.push(cur);

  // Chunk oversized blocks at sentence boundaries.
  const pieces: { heading?: string; text: string }[] = [];
  for (const b of blocks) {
    const body = b.body.join("\n").trim();
    const words = body.split(/\s+/).length;
    if (words <= maxWords) {
      pieces.push({ heading: b.heading, text: body || b.heading || "" });
      continue;
    }
    const sentences = body.match(/[^.!?\n]+[.!?]*["”]?\s*/g) ?? [body];
    let acc = "";
    let first = true;
    for (const s of sentences) {
      if ((acc + s).split(/\s+/).length > maxWords && acc) {
        pieces.push({ heading: first ? b.heading : `${b.heading ?? "Beat"} (cont.)`, text: acc.trim() });
        acc = "";
        first = false;
      }
      acc += s;
    }
    if (acc.trim()) pieces.push({ heading: first ? b.heading : `${b.heading ?? "Beat"} (cont.)`, text: acc.trim() });
  }

  let t = 0;
  return pieces.map((p, index) => {
    const dur = estimateSeconds(p.text);
    const beat: ScriptBeat = { index, heading: p.heading, text: p.text, start: Math.round(t), end: Math.round(t + dur) };
    t += dur;
    return beat;
  });
}
