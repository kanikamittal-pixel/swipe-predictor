# Swipe Predictor — Magicroll AI (Quest 02)

Predict where viewers swipe away from a micro-drama **from the script, before production**, explain why, suggest fixes, and point to historical dramas that held viewers through the same pattern (YouTube link + timestamp). Also monitors up to 10 micro-drama channels and ranks trending topics by view velocity and like rate.

Runs locally only. Not deployed.

## Run

```bash
npm install
npm run dev          # http://localhost:3100  (story)  ·  /dashboard (app)
```

Keys go in `.env.local` (see `.env.example`). Without them the app still runs:

| Key | Without it |
|---|---|
| `ANTHROPIC_API_KEY` | Analyzer uses rubric rules + retrieval ("Rubric + RAG"). With it, Claude (`claude-opus-5-5`) writes the diagnosis from the same rubric + retrieved evidence. |
| `YOUTUBE_API_KEY` | Trend monitor shows labelled sample data. |
| `SCAN_INTERVAL_HOURS` | Defaults to 4. `0` turns the background scheduler off. |

## How the analyzer works

1. `lib/script.ts` splits the script into beats (scene headings, else paragraphs) and estimates timing.
2. `lib/heuristics.ts` scores each beat against `data/rubric.json` (hook, escalation, exposition, pacing, clarity, payoff, cliffhanger).
3. `lib/rag.ts` retrieves similar beats from `data/corpus/*.json` (BM25) with their real retention drop. Beats that held viewers better than the median at the same position become "learn from" examples, with a `youtube.com/watch?v=…&t=…s` link.
4. `lib/analyze.ts` combines both into a per-beat swipe risk and a predicted retention curve. In Claude mode the model may only cite example keys that retrieval returned, so links can't be invented.

## Data still to plug in

- **Historical corpus** → `data/corpus/<anything>.json`. Shape is in `data/corpus/sample.json`. Once any non-sample file exists, the sample is ignored.
- **Rubric** → replace `data/rubric.json` (read on every request).
- **Channel list (Excel)** → `data/channels.json` (`handle`, `name`, `language`).
- **YouTube Data API v3 key** → `.env.local`.

## Before deploying (not done yet)

- Storage is JSON files in `data/runtime/`, so it needs a database on Vercel.
- The dashboard needs an admin login, as in Podcast Intelligence.
- `vercel.json` schedules `/api/cron/scan` every 4h (needs `CRON_SECRET`; sub-daily crons need a Pro plan).
