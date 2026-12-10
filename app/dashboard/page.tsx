"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Analyzer from "@/components/Analyzer";
import { Channels, Trends } from "@/components/Monitor";

type Status = {
  claude: boolean;
  youtube: boolean;
  corpus: { sample: boolean; dramas: number; beats: number };
  transcripts: { ready: boolean; ok: number; none: number };
  rubric: { version: string; note?: string; criteria: { id: string; name: string; weight: number }[] };
  scanIntervalHours: number;
};

const TABS = ["Script analyzer", "Trend monitor", "Channels", "Data & rubric"] as const;

function DataTab({ s }: { s: Status | null }) {
  if (!s) return null;
  return (
    <div className="grid-2" style={{ gridTemplateColumns: "1fr 1fr" }}>
      <div className="panel pad">
        <h3>Historical corpus (RAG)</h3>
        <p className="muted">
          {s.corpus.sample ? "Sample corpus loaded" : "Corpus loaded"}: <b>{s.corpus.dramas}</b> dramas, <b>{s.corpus.beats}</b> beats.
        </p>
        <p className="muted" style={{ fontSize: 14 }}>
          Drop JSON files into <code>data/corpus/</code>. Each drama: <code>id, title, channel, videoId, beats[]</code>; each beat:{" "}
          <code>start, end, text, retention, tags[]</code> (retention = share of viewers still watching at the end of the beat).
          As soon as one non-sample file exists, the sample is ignored.
        </p>
        <div className="notice">Waiting on: historical YouTube retention + scripts. Retrieval is BM25 today and can move to embeddings once the corpus size justifies it.</div>
      </div>
      <div className="panel pad">
        <h3>Transcripts · youtube-transcript-api</h3>
        <p className="muted">
          {s.transcripts.ready ? "Python fetcher ready" : "Python fetcher not set up (see README)"} · <b>{s.transcripts.ok}</b> transcripts cached
          {s.transcripts.none > 0 && <>, {s.transcripts.none} videos without captions</>}.
        </p>
        <p className="muted" style={{ fontSize: 14 }}>
          Each trend scan pulls captions for the fastest-growing videos and tags topics from what is actually said, not just the title.
          To grow the RAG corpus: fetch transcripts, put retention as <code>data/retention/&lt;videoId&gt;.csv</code> (seconds, retention), then run{" "}
          <code>.venv/bin/python scripts/transcripts.py corpus</code>. Transcript lines become timed beats, so every suggestion links to the exact second.
        </p>
      </div>
      <div className="panel pad">
        <h3>Rubric · {s.rubric.version}</h3>
        {s.rubric.note && <p className="muted" style={{ fontSize: 14 }}>{s.rubric.note}</p>}
        <table className="tbl">
          <thead><tr><th>Criterion</th><th>Weight</th></tr></thead>
          <tbody>
            {s.rubric.criteria.map((c) => (
              <tr key={c.id}><td>{c.name} <span className="tag">{c.id}</span></td><td>{Math.round(c.weight * 100)}%</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Script analyzer");
  const [status, setStatus] = useState<Status | null>(null);
  useEffect(() => { fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => {}); }, []);

  return (
    <>
      <nav className="nav">
        <Link href="/" className="brand"><span className="brand-mark">▶</span> Swipe Predictor <small>by Magicroll AI</small></Link>
        <div className="status">
          <span className={`pill${status?.claude ? "" : " off"}`}><span className="dot" />Claude {status?.claude ? "on" : "off"}</span>
          <span className={`pill${status?.youtube ? "" : " off"}`}><span className="dot" />YouTube API {status?.youtube ? "on" : "off"}</span>
          <span className={`pill${status && !status.corpus.sample ? "" : " off"}`}><span className="dot" />{status?.corpus.sample ? "Sample corpus" : "Corpus loaded"}</span>
        </div>
      </nav>
      <main className="dash">
        <div className="dash-head">
          <div>
            <div className="eyebrow">Magicroll AI · Quest 02</div>
            <h1 style={{ marginTop: 6 }}>Predict the swipe. Fix the script.</h1>
          </div>
        </div>
        <div className="tabs">
          {TABS.map((t) => (
            <button key={t} className={`tab${tab === t ? " on" : ""}`} onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>
        {tab === "Script analyzer" && <Analyzer />}
        {tab === "Trend monitor" && <Trends />}
        {tab === "Channels" && <Channels />}
        {tab === "Data & rubric" && <DataTab s={status} />}
      </main>
    </>
  );
}
