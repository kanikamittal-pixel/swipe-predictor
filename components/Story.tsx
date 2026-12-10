"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const SCRIPT = [
  { t: "0:00", text: "INT. MALHOTRA HOUSE — Breakfast. Family talks about the weather.", risk: 71, sev: "high" },
  { t: "0:09", text: "SAAS: Let me explain how this business started thirty years ago…", risk: 64, sev: "high" },
  { t: "0:27", text: "Bahu finds a hidden letter in the puja room.", risk: 33, sev: "low" },
  { t: "0:36", text: "She reads it. Gasps. The door creaks open behind her —", risk: 22, sev: "low" },
];

const CHANNELS = ["RS", "DB", "SM", "GS", "FX", "KK", "ST", "CS", "QT", "BS"];
const TOPICS = [
  ["Hidden identity / heir", 92],
  ["CEO / billionaire romance", 84],
  ["Revenge", 77],
  ["Contract marriage", 63],
  ["Saas-bahu drama", 51],
] as const;

const sevColor = (s: string) => (s === "high" ? "#e879f9" : s === "medium" ? "#a855f7" : "#8b7aa6");

export default function Story() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      // Reading progress bar
      gsap.to(".progress", { scaleX: 1, ease: "none", scrollTrigger: { start: 0, end: "max", scrub: 0.3 } });

      // 1 — Hero entrance + phone loop that "swipes away"
      gsap.from(".hero .reveal", { y: 40, opacity: 0, duration: 1, stagger: 0.12, ease: "power3.out" });
      const phone = gsap.timeline({ repeat: -1, repeatDelay: 0.6 });
      phone
        .fromTo(".phone .meter i", { width: "0%" }, { width: "38%", duration: 2.2, ease: "none" })
        .to(".swipe-hint", { opacity: 1, y: -10, duration: 0.35 })
        .to(".phone .frame, .phone .scene", { yPercent: -100, duration: 0.5, ease: "power2.in" })
        .set(".swipe-hint", { opacity: 0, y: 0 })
        .set(".phone .frame, .phone .scene", { yPercent: 100 })
        .to(".phone .frame, .phone .scene", { yPercent: 0, duration: 0.6, ease: "power3.out" });
      gsap.to(".hero .glow", { yPercent: 30, scrollTrigger: { trigger: ".hero", start: "top top", end: "bottom top", scrub: true } });

      // 2 — The problem: retention curve draws itself, drop markers pop
      const path = document.querySelector<SVGPathElement>(".curve-path");
      if (path) {
        const len = path.getTotalLength();
        gsap.set(path, { strokeDasharray: len, strokeDashoffset: len });
        const tl = gsap.timeline({
          scrollTrigger: { trigger: ".s-problem", start: "top top", end: "+=1400", scrub: 1, pin: true },
        });
        tl.to(path, { strokeDashoffset: 0, ease: "none", duration: 3 })
          .from(".drop-mark", { scale: 0, opacity: 0, transformOrigin: "center", stagger: 0.5, duration: 0.4 }, 0.6)
          .from(".s-problem .counter", { textContent: 0, snap: { textContent: 1 }, duration: 2.5, ease: "none" }, 0)
          .from(".s-problem .late", { opacity: 0, y: 20, duration: 0.6 }, 2.4);
      }

      // 3 — Script in: each beat lights up with its swipe risk
      const lines = gsap.utils.toArray<HTMLElement>(".script-line");
      const st = gsap.timeline({
        scrollTrigger: { trigger: ".s-script", start: "top top", end: "+=1600", scrub: 1, pin: true },
      });
      st.from(".s-script .copy > *", { opacity: 0, y: 30, stagger: 0.2, duration: 0.6 });
      lines.forEach((el) => {
        const c = el.dataset.color!;
        st.to(el, { borderColor: c, backgroundColor: `${c}1f`, color: "#ffffff", duration: 0.5 }).to(
          el.querySelector(".r"),
          { opacity: 1, color: c, duration: 0.3 },
          "<0.2",
        );
      });

      // 4 — Why + fix + proof cards
      gsap.from(".s-why .card", {
        y: 80,
        opacity: 0,
        rotateX: -12,
        stagger: 0.18,
        duration: 0.9,
        ease: "power3.out",
        scrollTrigger: { trigger: ".s-why", start: "top 65%" },
      });

      // 5 — Learn from dramas that held viewers
      gsap.from(".proof-row", {
        x: 120,
        opacity: 0,
        stagger: 0.15,
        duration: 0.8,
        ease: "power3.out",
        scrollTrigger: { trigger: ".s-proof", start: "top 60%" },
      });

      // 6 — Trend radar: channels orbit in, topic bars grow, sweep rotates
      gsap.to(".radar .sweep", { rotate: 360, duration: 4, repeat: -1, ease: "none" });
      const rt = gsap.timeline({ scrollTrigger: { trigger: ".s-trends", start: "top top", end: "+=1200", scrub: 1, pin: true } });
      rt.from(".radar .chan", { scale: 0, opacity: 0, stagger: 0.12, duration: 0.5 });
      gsap.utils.toArray<HTMLElement>(".bar-fill").forEach((b) => rt.to(b, { width: `${b.dataset.v}%`, duration: 0.6 }, "<0.15"));

      // 7 — CTA
      gsap.from(".cta > *", { y: 40, opacity: 0, stagger: 0.15, duration: 0.8, scrollTrigger: { trigger: ".cta", start: "top 70%" } });
    }, root);
    return () => ctx.revert();
  }, []);

  return (
    <div ref={root} className="story">
      <div className="progress" />
      <nav className="nav">
        <div className="brand">
          <span className="brand-mark">▶</span> Swipe Predictor <small>by Magicroll AI</small>
        </div>
        <div className="row">
          <a className="btn btn-ghost btn-sm" href="#how">How it works</a>
          <Link className="btn btn-primary btn-sm" href="/dashboard">Open dashboard</Link>
        </div>
      </nav>

      {/* 1 — Hero */}
      <section className="hero">
        <div className="glow" style={{ width: 620, height: 620, background: "#9333ea", top: -120, right: -160 }} />
        <div className="glow" style={{ width: 380, height: 380, background: "#e879f9", bottom: -60, left: "30%", opacity: 0.25 }} />
        <div className="hero-grid">
          <div>
            <span className="pill reveal"><span className="dot" /> Quest 02 · Swipe Predictor</span>
            <h1 className="reveal" style={{ marginTop: 22 }}>
              Know where viewers <span className="grad">swipe</span> — before you shoot.
            </h1>
            <p className="lead reveal">
              Paste a micro-drama script. See the exact seconds your audience will drop, why they drop, how to fix it, and
              which hit dramas solved the same problem — with the YouTube timestamp to prove it.
            </p>
            <div className="row reveal">
              <Link className="btn btn-primary" href="/dashboard">Analyse a script →</Link>
              <a className="btn btn-ghost" href="#how">See the story</a>
            </div>
          </div>
          <div className="phone">
            <div className="scene" />
            <div className="frame">
              <div className="caption">“You were never my wife. Sign the papers.”</div>
              <div className="meter"><i /></div>
            </div>
            <div className="swipe-hint">↑ swiped away</div>
          </div>
        </div>
      </section>

      {/* 2 — Problem */}
      <section className="s-problem" id="how">
        <div className="split">
          <div className="copy">
            <span className="eyebrow">The problem</span>
            <h2 style={{ margin: "14px 0 18px" }}>
              <span className="counter">62</span>% of viewers were gone by the end.
            </h2>
            <p>
              Today, drop-off shows up in YouTube Analytics <b>after</b> the episode is shot, edited and uploaded. Every
              swipe point is a production budget already spent.
            </p>
            <p className="late" style={{ color: "var(--lilac)" }}>The fix should happen at the script stage — where it costs nothing.</p>
          </div>
          <div className="panel curve-card">
            <svg viewBox="0 0 600 340">
              <defs>
                <linearGradient id="cg" x1="0" x2="1">
                  <stop offset="0" stopColor="#a855f7" />
                  <stop offset="1" stopColor="#e879f9" />
                </linearGradient>
              </defs>
              {[0, 1, 2, 3].map((i) => (
                <line key={i} x1="40" x2="580" y1={30 + i * 85} y2={30 + i * 85} stroke="rgba(255,255,255,.06)" />
              ))}
              <text x="40" y="20" fill="#6e6680" fontSize="12">Audience retention</text>
              <text x="540" y="330" fill="#6e6680" fontSize="12">0:44</text>
              <path
                className="curve-path"
                d="M40 30 C 80 34, 100 60, 140 92 S 220 150, 260 205 S 330 220, 380 228 S 470 250, 580 262"
                fill="none"
                stroke="url(#cg)"
                strokeWidth="4"
                strokeLinecap="round"
              />
              {[
                [140, 92, "0:09 · slow open"],
                [260, 205, "0:22 · backstory monologue"],
                [580, 262, "0:44 · flat ending"],
              ].map(([x, y, l]) => (
                <g key={String(l)} className="drop-mark">
                  <circle cx={x as number} cy={y as number} r="9" fill="#e879f9" opacity=".25" />
                  <circle cx={x as number} cy={y as number} r="4.5" fill="#fff" />
                  <text x={(x as number) - 8} y={(y as number) - 16} fill="#e9d5ff" fontSize="13" textAnchor={x === 580 ? "end" : "start"}>
                    {l}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </div>
      </section>

      {/* 3 — Script in */}
      <section className="s-script">
        <div className="split">
          <div className="copy">
            <span className="eyebrow">Step 1 · Script in</span>
            <h2 style={{ margin: "14px 0 18px" }}>Every beat gets a swipe-risk score.</h2>
            <p>
              The script is split into timed beats. Each beat is scored against the Magicroll rubric and matched against
              historical beats whose real YouTube retention is already known.
            </p>
          </div>
          <div className="panel script-card">
            {SCRIPT.map((l) => (
              <div className="script-line" key={l.t} data-color={sevColor(l.sev)}>
                <span className="t">{l.t}</span>
                <span>{l.text}</span>
                <span className="r">{l.risk}%</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4 — Why + fix */}
      <section className="s-why" style={{ flexDirection: "column", alignItems: "flex-start" }}>
        <span className="eyebrow">Step 2 · Diagnose</span>
        <h2 style={{ marginTop: 14, maxWidth: "18ch" }}>Where, why, and what to change.</h2>
        <div className="cards3" style={{ perspective: 900 }}>
          <div className="panel card">
            <div className="ico">⏱</div>
            <h3>Where</h3>
            <p>“0:09–0:27 — 64% swipe risk.” A predicted retention curve shows the exact second the audience leaks.</p>
          </div>
          <div className="panel card">
            <div className="ico">🔍</div>
            <h3>Why</h3>
            <p>“The mother-in-law explains thirty years of backstory. Similar monologues lost 19% of viewers.”</p>
          </div>
          <div className="panel card">
            <div className="ico">✦</div>
            <h3>Fix</h3>
            <p>“Cut to one line and reveal it through the hidden letter instead. Move the letter to the cold open.”</p>
          </div>
        </div>
      </section>

      {/* 5 — Proof */}
      <section className="s-proof">
        <div className="split">
          <div className="copy">
            <span className="eyebrow">Step 3 · Learn from what held</span>
            <h2 style={{ margin: "14px 0 18px" }}>Copy the pattern that kept viewers watching.</h2>
            <p>
              For every risky beat, Swipe Predictor surfaces dramas with the same pattern that <b>didn’t</b> lose their
              audience — and links straight to the second it happens on YouTube.
            </p>
          </div>
          <div>
            {[
              ["0:03", "Hidden Heiress Returns — Ep 1", "Cold-open humiliation → instant reveal", "−3% drop"],
              ["0:13", "Billionaire's Secret Twin — Ep 4", "Backstory as a 3-second flash, not a speech", "−2% drop"],
              ["0:19", "Revenge of the Rejected Bride — Ep 2", "Ends on an open question", "−2% drop"],
            ].map(([t, title, why, d]) => (
              <div className="proof-row" key={title}>
                <span className="ts">▶ {t}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700 }}>{title}</div>
                  <div className="muted" style={{ fontSize: 14 }}>{why}</div>
                </div>
                <span className="pill">{d}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6 — Trends */}
      <section className="s-trends">
        <div className="split">
          <div>
            <div className="radar">
              <div className="ring" />
              <div className="ring" />
              <div className="ring" />
              <div className="sweep" />
              <div className="core" />
              {CHANNELS.map((c, i) => {
                const a = (i / CHANNELS.length) * Math.PI * 2;
                const r = i % 2 ? 41 : 30;
                return (
                  <div className="chan" key={c} style={{ left: `${50 + Math.cos(a) * r}%`, top: `${50 + Math.sin(a) * r}%` }}>
                    {c}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="copy">
            <span className="eyebrow">Step 4 · Trend radar</span>
            <h2 style={{ margin: "14px 0 18px" }}>10 channels. Rescanned every few hours.</h2>
            <p>
              Pick any 10 micro-drama channels from the approved list. A background scheduler pulls their latest uploads
              from the YouTube Data API and ranks topics by view velocity and like rate — not just by what’s being made.
            </p>
            <div className="bars">
              {TOPICS.map(([t, v]) => (
                <div className="bar-row" key={t}>
                  <span>{t}</span>
                  <div className="bar-track"><div className="bar-fill" data-v={v} /></div>
                  <b style={{ fontFamily: "var(--font-head)" }}>{v}</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 7 — CTA */}
      <section className="cta">
        <div className="glow" style={{ width: 700, height: 400, background: "#9333ea", top: "20%", left: "50%", marginLeft: -350, opacity: 0.3 }} />
        <span className="eyebrow" style={{ position: "relative" }}>Fix it on paper</span>
        <h2 style={{ position: "relative", marginTop: 16 }}>Stop paying to find out where viewers leave.</h2>
        <div className="row" style={{ justifyContent: "center", marginTop: 32, position: "relative" }}>
          <Link className="btn btn-primary" href="/dashboard">Open the dashboard →</Link>
        </div>
      </section>
      <footer className="footer">
        <span>Swipe Predictor · built for Magicroll AI</span>
        <span>Local preview — not deployed</span>
      </footer>
    </div>
  );
}
