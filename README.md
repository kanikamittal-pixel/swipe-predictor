# Swipe Predictor — Magicroll AI (Quest 02)

Predict where viewers swipe away from a micro-drama **from the script, before production**, explain why, suggest fixes, and point to historical dramas that held viewers through the same pattern (YouTube link + timestamp). Also monitors up to 10 micro-drama channels and ranks trending topics by view velocity and like rate.

Runs locally only. Not deployed.

## Run

```bash
npm install
npm run dev          # http://localhost:3100  (story)  ·  /dashboard (app)
```

Optional, for transcripts (Python 3.10+):

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
```

Keys go in `.env.local` (see `.env.example`). Without them the app still runs:

| Key | Without it |
|---|---|
| `ANTHROPIC_API_KEY` | Analyzer uses rubric rules + retrieval ("Rubric + RAG"). With it, Claude (`claude-opus-5-5`) writes the diagnosis from the same rubric + retrieved evidence. |
| `YOUTUBE_API_KEY` | Trend monitor still scans the real channels through YouTube's public feeds (latest 15 uploads each, views + likes). The key adds 30 uploads per channel, duration and comments. |
| `ADMIN_PASSWORD` | No login. Set it to put the dashboard and API behind a password (do this before deploying). |
| `SCAN_INTERVAL_HOURS` | Defaults to 4. `0` turns the background scheduler off. |

## How the analyzer works

1. `lib/script.ts` splits the script into beats (scene headings, else paragraphs) and estimates timing.
2. `lib/heuristics.ts` scores each beat against `data/rubric.json` (hook, escalation, exposition, pacing, clarity, payoff, cliffhanger).
3. `lib/rag.ts` retrieves similar beats from `data/corpus/*.json` (BM25) with their real retention drop. Beats that held viewers better than the median at the same position become "learn from" examples, with a `youtube.com/watch?v=…&t=…s` link.
4. `lib/analyze.ts` combines both into a per-beat swipe risk and a predicted retention curve. In Claude mode the model may only cite example keys that retrieval returned, so links can't be invented.

## Transcripts (youtube-transcript-api)

`scripts/transcripts.py` pulls YouTube captions (manual first, then auto-generated; Hindi, then English, then whatever exists) into `data/runtime/transcripts/<videoId>.json`.

- **Trend monitor:** each scan fetches captions for the 15 fastest-growing videos (`TRANSCRIPTS_PER_SCAN`) and tags topics from the opening dialogue, not just the clickbait title. Videos tagged this way show "from transcript".
- **RAG corpus:** transcript lines become timed beats. Add retention for a video as `data/retention/<videoId>.csv` (`seconds,retention`, 0-1 or %), then build the corpus:

```bash
.venv/bin/python scripts/transcripts.py fetch <videoId or URL> ...   # or: fetch --trending 20
.venv/bin/python scripts/transcripts.py corpus                         # writes data/corpus/youtube.json
```

For long lists (thousands of videos) add `--ids-file ids.txt --patient`: on a YouTube block it waits (10 min, doubling to 1 h) and continues; rerunning skips everything already fetched. `scripts/export_dataset.py` writes fetched transcripts into the Indian Micro-Drama Market Dataset workbook (`data/dataset/`, gitignored).

The app picks up the new corpus without a restart. Transcripts, retention files and `youtube.json` are gitignored so your data stays out of the public repo.

Limits: captions give **what is said and when**, not retention; YouTube only gives retention to the channel owner (Studio export or YouTube Analytics API). Videos with no captions are skipped. YouTube rate-limits caption requests and blocks most cloud IPs, so on a server this needs a proxy (the library supports one).

## Data still to plug in

- **Historical corpus** → `data/corpus/<anything>.json`. Shape is in `data/corpus/sample.json`. Once any non-sample file exists, the sample is ignored.
- **Rubric** → replace `data/rubric.json` (read on every request).
- **Channel list (Excel)** → `data/channels.json` (`handle`, `name`, `language`, optional `channelId`). Until then it holds 13 real micro-drama channels checked on YouTube (ReelShort, DramaBox, DramaWave, NetShort, ShortMax, Kuku TV, Story TV, Drama Deewana Hindi, StardustTV, MoboReels, FlickReels, Chai Shots, Bullet).
- **YouTube Data API v3 key** → `.env.local`.
- **Retention per video** → `data/retention/<videoId>.csv`, joined with transcripts (see above).

## Before deploying (not done yet)

- Storage is JSON files in `data/runtime/`, so it needs a database on Vercel.
- Set `ADMIN_PASSWORD` (login is built: `proxy.ts` guards `/dashboard` and `/api/*`; the story page stays public).
- Transcript fetching needs a proxy on a server (YouTube blocks most cloud IPs), or keep running it from a laptop.
- `vercel.json` schedules `/api/cron/scan` every 4h (needs `CRON_SECRET`; sub-daily crons need a Pro plan).
