"use client";

import { useState } from "react";

export default function Login() {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const res = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: pw }) });
    setBusy(false);
    if (!res.ok) return setErr("Wrong password");
    const next = new URLSearchParams(location.search).get("next");
    location.href = next?.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  }

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <form className="panel pad" onSubmit={submit} style={{ width: "min(380px, 100%)", display: "grid", gap: 14 }}>
        <div className="eyebrow">Magicroll AI · Swipe Predictor</div>
        <h2 style={{ margin: 0 }}>Team login</h2>
        <input type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Password" aria-label="Password"
          style={{ padding: "12px 14px", borderRadius: 10, border: "1px solid var(--line, #2a2a2a)", background: "transparent", color: "inherit", font: "inherit" }} />
        {err && <div className="notice">{err}</div>}
        <button className="btn btn-primary" disabled={busy || !pw}>{busy ? "Checking…" : "Open dashboard"}</button>
      </form>
    </main>
  );
}
