"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import type { AnalysisResult, BeatAnalysis, Evidence } from "@/lib/types";
import { SAMPLE_SCRIPT, SAMPLE_TITLE } from "./sampleScript";

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const riskColor = (r: number) => (r >= 60 ? "#e879f9" : r >= 38 ? "#a855f7" : "#8b7aa6");

function Curve({ result, onPick }: { result: AnalysisResult; onPick: (i: number) => void }) {
  const W = 760, H = 230, L = 44, R = 16, T = 18, B = 34;
  const max = Math.max(1, result.durationSec);
  const x = (t: number) => L + (t / max) * (W - L - R);
  const y = (r: number) => T + (1 - r) * (H - T - B);
  const pts = result.curve.map((p) => `${x(p.t)},${y(p.retention)}`).join(" L ");
  const ref = useRef<SVGPathElement>(null);
  useEffect(() => {
    const p = ref.current;
    if (!p) return;
    const len = p.getTotalLength();
    gsap.fromTo(p, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 1.2, ease: "power2.out" });
  }, [result]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto" }}>
      {[1, 0.75, 0.5, 0.25].map((r) => (
        <g key={r}>
          <line x1={L} x2={W - R} y1={y(r)} y2={y(r)} stroke="rgba(255,255,255,.06)" />
          <text x={L - 8} y={y(r) + 4} fill="#6e6680" fontSize="11" textAnchor="end">{Math.round(r * 100)}%</text>
        </g>
      ))}
      {result.beats.map((b) => (
        <rect
          key={b.index}
          x={x(b.start)}
          y={T}
          width={Math.max(2, x(b.end) - x(b.start) - 1)}
          height={H - T - B}
          fill={riskColor(b.risk)}
          opacity={0.05 + (b.risk / 100) * 0.22}
          style={{ cursor: "pointer" }}
          onClick={() => onPick(b.index)}
        >
          <title>{`${fmt(b.start)}–${fmt(b.end)} · ${b.risk}% swipe risk`}</title>
        </rect>
      ))}
      <path d={`M ${L},${y(1)} L ${pts} L ${x(max)},${H - B} L ${L},${H - B} Z`} fill="url(#area)" opacity=".35" />
      <defs>
        <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#9333ea" />
          <stop offset="1" stopColor="#9333ea" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path ref={ref} d={`M ${L},${y(1)} L ${pts}`} fill="none" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round" />
      {result.beats.filter((b) => b.risk >= 60).map((b) => (
        <g key={b.index} onClick={() => onPick(b.index)} style={{ cursor: "pointer" }}>
          <circle cx={x(b.end)} cy={y(result.curve[b.index + 1]?.retention ?? 1)} r="6" fill="#e879f9" />
          <text x={x(b.end)} y={y(result.curve[b.index + 1]?.retention ?? 1) - 12} fill="#fae8ff" fontSize="11" textAnchor="end">
            {fmt(b.start)}–{fmt(b.end)} · {b.risk}%
          </text>
        </g>
      ))}
      {result.beats.map((b) => (
        <text key={`t${b.index}`} x={x(b.start)} y={H - 12} fill="#6e6680" fontSize="10">{fmt(b.start)}</text>
      ))}
    </svg>
  );
}

function EvidenceRow({ e, warn }: { e: Evidence; warn?: boolean }) {
  return (
    <div className={`ex${warn ? " warn" : ""}`}>
      <a className="ts" href={e.url} target="_blank" rel="noreferrer" title={e.sample ? "Sample corpus — placeholder link" : "Open on YouTube at this second"}>
        ▶ {fmt(e.start)}
      </a>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 700 }}>
          {e.title} {e.sample && <span className="tag">sample</span>}
        </div>
        <div className="meta">{e.text}</div>
        <div className="meta" style={{ marginTop: 4 }}>
          {e.channel} · lost {(e.drop * 100).toFixed(1)}% of viewers over {Math.round(e.end - e.start)}s
        </div>
      </div>
    </div>
  );
}

function Beat({ b, open }: { b: BeatAnalysis; open: boolean }) {
  return (
    <div id={`beat-${b.index}`} className={`panel beat ${b.severity}`} style={open ? { outline: "1px solid var(--purple-2)" } : undefined}>
      <div className="beat-head">
        <span className="risk-badge">{b.risk}% swipe risk</span>
        <span className="ts" style={{ background: "transparent", border: "1px solid var(--line-strong)", color: "var(--lilac)" }}>
          {fmt(b.start)}–{fmt(b.end)}
        </span>
        <b>{b.heading ?? `Beat ${b.index + 1}`}</b>
        <span className="spacer" />
        {b.criteria.map((c) => <span key={c} className="tag">{c}</span>)}
      </div>
      <p className="beat-text">{b.text}</p>
      <div className="beat-cols">
        <div>
          <h4>Why viewers drop</h4>
          <ul>{b.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
          {b.fixes.length > 0 && (
            <>
              <h4 style={{ marginTop: 14 }}>How to fix it</h4>
              <ul>{b.fixes.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </>
          )}
        </div>
        <div>
          {b.examples.length > 0 && (
            <>
              <h4>Learn from — held viewers</h4>
              {b.examples.map((e) => <EvidenceRow key={e.key} e={e} />)}
            </>
          )}
          {b.warnings.length > 0 && b.severity !== "low" && (
            <>
              <h4 style={{ marginTop: 14 }}>Similar beats that lost viewers</h4>
              {b.warnings.map((e) => <EvidenceRow key={e.key} e={e} warn />)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Analyzer() {
  const [title, setTitle] = useState("");
  const [script, setScript] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [history, setHistory] = useState<AnalysisResult[]>([]);

  useEffect(() => {
    fetch("/api/analyze").then((r) => r.json()).then(setHistory).catch(() => {});
  }, []);

  async function run() {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, script }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Analysis failed");
      setResult(data);
      setHistory((h) => [data, ...h].slice(0, 25));
      setPicked(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function pick(i: number) {
    setPicked(i);
    document.getElementById(`beat-${i}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const high = result?.beats.filter((b) => b.risk >= 60).length ?? 0;

  return (
    <div className="grid-2">
      <div className="panel pad editor">
        <label className="lbl">Episode title</label>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Contract Wife — Ep 3" />
        <div className="row" style={{ margin: "16px 0 8px" }}>
          <label className="lbl" style={{ margin: 0 }}>Script</label>
          <span className="spacer" />
          <button className="btn btn-ghost btn-sm" onClick={() => { setTitle(SAMPLE_TITLE); setScript(SAMPLE_SCRIPT); }}>
            Load sample script
          </button>
        </div>
        <textarea
          className="input"
          value={script}
          onChange={(e) => setScript(e.target.value)}
          placeholder={"SCENE 1 — INT. OFFICE — DAY\nRHEA: You fired me in front of everyone?\n..."}
        />
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn btn-primary" disabled={busy || !script.trim()} onClick={run}>
            {busy ? <><span className="spin" /> Analysing…</> : "Predict drop-offs"}
          </button>
          <span className="dim" style={{ fontSize: 12 }}>Scene headings (SCENE / INT. / EXT.) become beats.</span>
        </div>
        {err && <p style={{ color: "#f0abfc" }}>{err}</p>}
        {history.length > 0 && (
          <div style={{ marginTop: 22 }}>
            <label className="lbl">Recent analyses</label>
            {history.slice(0, 6).map((h) => (
              <button key={h.createdAt} className="chan-card" style={{ width: "100%", marginTop: 6, padding: "10px 12px" }} onClick={() => setResult(h)}>
                <span style={{ flex: 1 }}>{h.title}</span>
                <span className="dim" style={{ fontSize: 12 }}>{Math.round(h.predictedCompletion * 100)}% finish</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div>
        {!result ? (
          <div className="panel empty">
            <h3 style={{ color: "#fff", marginBottom: 8 }}>Paste a script to see where viewers will swipe.</h3>
            <p>You’ll get a predicted retention curve, a risk score per beat, the reason, a fix, and dramas that held viewers through the same pattern.</p>
          </div>
        ) : (
          <>
            {result.corpusIsSample && (
              <div className="notice" style={{ marginBottom: 14 }}>
                Using the <b>sample corpus</b> and the <b>placeholder rubric ({result.rubricVersion})</b>. Links marked “sample” are placeholders until your historical YouTube + script data is loaded.
              </div>
            )}
            <div className="kpis">
              <div className="panel kpi"><div className="k">Predicted finish rate</div><div className="v grad">{Math.round(result.predictedCompletion * 100)}%</div></div>
              <div className="panel kpi"><div className="k">Runtime (est.)</div><div className="v">{fmt(result.durationSec)}</div></div>
              <div className="panel kpi"><div className="k">High-risk beats</div><div className="v">{high} / {result.beats.length}</div></div>
              <div className="panel kpi"><div className="k">Engine</div><div className="v" style={{ fontSize: 18, marginTop: 8 }}>{result.mode === "claude" ? "Claude + RAG" : "Rubric + RAG"}</div></div>
            </div>
            <div className="panel pad" style={{ marginTop: 14 }}>
              <div className="row">
                <h3>Predicted audience retention</h3>
                <span className="spacer" />
                <span className="dim" style={{ fontSize: 12 }}>Click a band to jump to that beat</span>
              </div>
              <Curve result={result} onPick={pick} />
              <p className="muted" style={{ margin: "8px 0 0" }}>{result.summary}</p>
              {result.topFixes.length > 0 && (
                <>
                  <h4 style={{ margin: "16px 0 6px", fontSize: 12, letterSpacing: ".12em", textTransform: "uppercase", color: "var(--purple-3)", fontFamily: "var(--font-body)" }}>
                    Highest-impact fixes
                  </h4>
                  <ol style={{ margin: 0, paddingLeft: 20 }}>{result.topFixes.map((f, i) => <li key={i} style={{ marginTop: 4 }}>{f}</li>)}</ol>
                </>
              )}
              {result.modelNote && <p className="dim" style={{ fontSize: 12, marginBottom: 0 }}>{result.modelNote}</p>}
            </div>
            <div style={{ marginTop: 14 }}>
              {result.beats.map((b) => <Beat key={b.index} b={b} open={picked === b.index} />)}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
