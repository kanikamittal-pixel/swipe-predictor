"use client";

import { useEffect, useState } from "react";
import type { Channel, TrendSnapshot } from "@/lib/types";

const n = (x: number) => (x >= 1e6 ? `${(x / 1e6).toFixed(1)}M` : x >= 1e3 ? `${(x / 1e3).toFixed(1)}K` : String(x));
const ago = (iso?: string) => {
  if (!iso) return "—";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 0) return `in ${Math.abs(m) < 60 ? `${-m}m` : `${Math.round(-m / 60)}h`}`;
  return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

type Sched = { intervalHours: number; lastRun?: string; nextRun?: string; lastError?: string };

export function Trends() {
  const [snap, setSnap] = useState<TrendSnapshot | null>(null);
  const [sched, setSched] = useState<Sched | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    fetch("/api/trends").then((r) => r.json()).then((d) => { setSnap(d.snapshot); setSched(d.scheduler); });
  useEffect(() => { load(); }, []);

  async function scan() {
    setBusy(true);
    try {
      await fetch("/api/scan", { method: "POST" });
      await load();
    } finally {
      setBusy(false);
    }
  }

  const maxScore = Math.max(1, ...(snap?.topics.map((t) => t.score) ?? [1]));

  return (
    <div>
      <div className="panel pad row" style={{ marginBottom: 14 }}>
        <div>
          <div className="eyebrow">Scheduler</div>
          <div style={{ marginTop: 4 }}>
            Every <b>{sched?.intervalHours ?? "—"}h</b> · last scan <b>{ago(snap?.scannedAt ?? sched?.lastRun)}</b> · next <b>{ago(sched?.nextRun)}</b>
            {snap && <span className="dim"> · {snap.windowDays}-day window · {snap.videos.length} videos</span>}
          </div>
        </div>
        <span className="spacer" />
        {snap?.source === "sample" && <span className="pill off"><span className="dot" />Sample data</span>}
        {snap?.source === "feed" && <span className="pill" title="Latest 15 uploads per channel from YouTube's public feeds. Add YOUTUBE_API_KEY for 30 per channel plus duration and comments."><span className="dot" />Live · public feeds</span>}
        {snap?.source === "youtube" && <span className="pill"><span className="dot" />Live · YouTube API</span>}
        <button className="btn btn-primary btn-sm" onClick={scan} disabled={busy}>
          {busy ? <><span className="spin" /> Scanning…</> : "Run scan now"}
        </button>
      </div>
      {snap?.source === "sample" && (
        <div className="notice" style={{ marginBottom: 14 }}>
          YouTube could not be reached on the last scan, so this is illustrative sample data. Run a scan again once you are online.
        </div>
      )}
      {snap?.errors.length ? (
        <div className="notice" style={{ marginBottom: 14 }}>
          {snap.errors.map((e) => <div key={e}>{e}</div>)}
        </div>
      ) : null}
      {!snap ? (
        <div className="panel empty">No scan yet. Click <b>Run scan now</b>.</div>
      ) : (
        <>
          <h3 style={{ margin: "6px 0 12px" }}>Trending topics</h3>
          <p className="muted" style={{ marginTop: -6 }}>Ranked by view velocity (50%), like rate (30%) and how many videos use the topic (20%).</p>
          <div className="topic-grid">
            {snap.topics.map((t, i) => (
              <div className="panel topic" key={t.topic}>
                <div className="row">
                  <span className="dim" style={{ fontFamily: "var(--font-head)", fontWeight: 800 }}>#{i + 1}</span>
                  <b style={{ fontSize: 16 }}>{t.topic}</b>
                  <span className="spacer" />
                  <span className="score grad">{t.score}</span>
                </div>
                <div className="bar-track" style={{ margin: "10px 0" }}>
                  <div className="bar-fill" style={{ width: `${(t.score / maxScore) * 100}%` }} />
                </div>
                <div className="muted" style={{ fontSize: 13 }}>
                  {t.videos} videos · {n(t.totalViews)} views · {n(t.avgViewsPerHour)}/hr · {(t.avgLikeRate * 100).toFixed(1)}% likes
                </div>
                <div style={{ marginTop: 8 }}>
                  {t.examples.map((e) => (
                    <div key={e.videoId} style={{ fontSize: 13, marginTop: 4 }}>
                      {e.videoId.startsWith("SAMPLE") ? (
                        <span>{e.title}</span>
                      ) : (
                        <a href={`https://www.youtube.com/watch?v=${e.videoId}`} target="_blank" rel="noreferrer">{e.title}</a>
                      )}
                      <span className="dim"> · {e.channelName} · {n(e.views)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <h3 style={{ margin: "26px 0 12px" }}>Fastest-growing videos</h3>
          <div className="panel" style={{ overflowX: "auto" }}>
            <table className="tbl">
              <thead>
                <tr><th>Video</th><th>Channel</th><th>Topics</th><th>Views</th><th>Views/hr</th><th>Like rate</th><th>Published</th></tr>
              </thead>
              <tbody>
                {snap.videos.slice(0, 25).map((v) => (
                  <tr key={v.videoId}>
                    <td style={{ maxWidth: 360 }}>
                      {v.videoId.startsWith("SAMPLE") ? v.title : <a href={`https://www.youtube.com/watch?v=${v.videoId}`} target="_blank" rel="noreferrer">{v.title}</a>}
                    </td>
                    <td>{v.channelName}</td>
                    <td>
                      {v.topics.map((t) => <span key={t} className="tag">{t}</span>)}
                      {v.hasTranscript && <span className="tag" title="Tagged from the opening lines of its captions (youtube-transcript-api)" style={{ opacity: 0.7 }}>from transcript</span>}
                    </td>
                    <td>{n(v.views)}</td>
                    <td><b>{n(v.viewsPerHour)}</b></td>
                    <td>{(v.likeRate * 100).toFixed(1)}%</td>
                    <td className="dim">{ago(v.publishedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

export function Channels() {
  const [data, setData] = useState<{ sample: boolean; note?: string; max: number; monitored: string[]; channels: Channel[] } | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [saved, setSaved] = useState("");

  useEffect(() => {
    fetch("/api/channels").then((r) => r.json()).then((d) => { setData(d); setSel(d.monitored); });
  }, []);

  if (!data) return <div className="panel empty">Loading…</div>;
  const toggle = (h: string) => { setSaved(""); setSel((s) => (s.includes(h) ? s.filter((x) => x !== h) : [...s, h])); };

  async function save() {
    const res = await fetch("/api/channels", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ monitored: sel }) });
    const d = await res.json();
    setSaved(res.ok ? `Saved — ${d.monitored.length} channels monitored. Next scan picks them up.` : d.error);
  }

  return (
    <div>
      <div className="panel pad row" style={{ marginBottom: 14 }}>
        <div>
          <div className="eyebrow">Monitoring</div>
          <div style={{ marginTop: 4 }}><b>{sel.length}</b> / {data.max} channels selected from the fixed list of {data.channels.length}</div>
        </div>
        <span className="spacer" />
        {saved && <span className="muted" style={{ fontSize: 13 }}>{saved}</span>}
        <button className="btn btn-primary btn-sm" onClick={save}>Save selection</button>
      </div>
      {(data.sample || data.note) && (
        <div className="notice" style={{ marginBottom: 14 }}>
          {data.note ?? "Placeholder channel list. It will be replaced by the channels in your Excel sheet."} (<code>data/channels.json</code>)
        </div>
      )}
      <div className="chan-grid">
        {data.channels.map((c) => {
          const on = sel.includes(c.handle);
          return (
            <button key={c.handle} className={`chan-card${on ? " on" : ""}`} disabled={!on && sel.length >= data.max} onClick={() => toggle(c.handle)}>
              <span className="avatar">
                {c.thumbnail ? <img src={c.thumbnail} alt="" width={40} height={40} /> : c.name.slice(0, 2).toUpperCase()}
              </span>
              <span>
                <b>{c.name}</b>
                <div className="dim" style={{ fontSize: 12 }}>
                  {c.handle} {c.language ? `· ${c.language}` : ""} {c.subscribers ? `· ${n(c.subscribers)} subs` : ""}
                </div>
              </span>
              <span className="check">{on ? "✓" : ""}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
