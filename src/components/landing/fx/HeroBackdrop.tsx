"use client";
/*
 * Hero arka planı seçici. Sunucu çıktısında sade CSS radarı vardır (LCP'yi beklemez, metin ve buton hemen tıklanır).
 * Sonra istemcide:
 *   - "hareketi azalt" açık            → static: durağan radar, animasyon yok
 *   - mobil / dokunmatik / WebGL yok    → lite: CSS ile dönen tarama (three.js hiç indirilmez)
 *   - masaüstü                          → webgl: tarayıcı boşa çıkınca three.js sahnesi tembel yüklenir;
 *                                         FPS düşerse (drei PerformanceMonitor) lite'a döner
 * Hero ekrandan çıkınca WebGL döngüsü ("never") ve CSS animasyonu durur.
 */
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

const HeroScene = dynamic(() => import("./HeroScene"), { ssr: false });

type Mode = "lite" | "static" | "webgl";

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
}

export function HeroBackdrop() {
  const ref = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>("lite");
  const [visible, setVisible] = useState(true);
  const [created, setCreated] = useState(false);
  const [reason, setReason] = useState("ssr");

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mobile = window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;
    let idle = 0;
    if (reduce) { setMode("static"); setReason("reduced-motion"); }
    else if (mobile) { setReason("mobile"); }
    else if (!webglAvailable()) { setReason("no-webgl"); }
    else {
      const start = () => { setMode("webgl"); setReason("desktop"); };
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      idle = ric ? ric(start, { timeout: 1500 }) : window.setTimeout(start, 600);
    }
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0 });
    if (ref.current) io.observe(ref.current);
    return () => {
      io.disconnect();
      const cic = (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
      if (cic) cic(idle); else clearTimeout(idle);
    };
  }, []);

  return (
    <div ref={ref} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden"
      data-hero-fx={mode} data-hero-fx-reason={reason} data-webgl-created={created ? "1" : "0"}>
      {/* sade radar: her zaman alt katman; WebGL üstüne yumuşakça gelir */}
      <div className={"hero-radar " + (mode === "static" ? "is-static" : "") + (visible ? "" : " is-paused")}
        style={{ opacity: mode === "webgl" && created ? 0 : 1 }}>
        <div className="hero-radar-rings" />
        <div className="hero-radar-sweep" />
      </div>
      {mode === "webgl" && (
        <div className="absolute inset-0 transition-opacity duration-1000" style={{ opacity: created ? 1 : 0 }}>
          <HeroScene active={visible} nodes={70}
            onCreated={() => setCreated(true)}
            onDecline={() => { setMode("lite"); setReason("low-fps"); }} />
        </div>
      )}
      {/* okunurluk: logo + başlık + metin + buton sütununun arkası koyu (radar orada çok sönük kalır), kenarlar zemine erir */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_48%_58%_at_50%_46%,rgba(7,7,7,0.9)_0%,rgba(7,7,7,0.78)_45%,rgba(7,7,7,0.35)_75%,transparent_100%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,transparent_0%,transparent_45%,rgba(7,7,7,0.55)_75%,#070707_100%)]" />
    </div>
  );
}
