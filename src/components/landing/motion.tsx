"use client";
/*
 * Tanıtım sayfası efektleri (yalnızca görsel katman; veri okumaz, Supabase'e dokunmaz).
 * - LazyMotion + `m`: framer-motion'un sadece gereken özellikleri yüklenir.
 * - "Hareketi azalt" açıksa: MotionConfig reducedMotion="user" transform'ları anlık yapar; globals.css'teki kurallar
 *   kaydırma/blur/tilt/parallax/glow'u kapatır, bölümler yalnızca sade fade-in ile gelir. Lenis, scramble, çizim,
 *   nabız noktası ve sayaç da bu tercihte çalışmaz.
 * - Hero içeriği hiç gizlenmez (LCP beklemez).
 */
import { useEffect, useRef, useState, type ComponentProps, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import {
  LazyMotion, MotionConfig, domAnimation, m, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform, type Variants,
} from "framer-motion";
import Lenis from "lenis";

const EASE = "easeOut" as const;
const prefersReduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const HEADER_OFFSET = 88;

/** Lenis ile ataletli, yumuşak kaydırma. Sayfa içi (#...) linkler de yumuşak kayar ve adres güncellenir. */
function SmoothScroll() {
  useEffect(() => {
    if (prefersReduced()) return;
    const lenis = new Lenis({ autoRaf: true, lerp: 0.09, wheelMultiplier: 0.9 });
    (window as Window & { __lenis?: Lenis }).__lenis = lenis;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href^='#']") as HTMLAnchorElement | null;
      const id = a?.getAttribute("href");
      if (!a || !id || id === "#" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.button !== 0) return;
      const target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      lenis.scrollTo(target as HTMLElement, { offset: -HEADER_OFFSET, duration: 1.2 });
      history.pushState(null, "", id);
    };
    document.addEventListener("click", onClick);
    return () => { document.removeEventListener("click", onClick); lenis.destroy(); delete (window as Window & { __lenis?: Lenis }).__lenis; };
  }, []);
  return null;
}

export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <SmoothScroll />
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}

const VIEW = { once: true, amount: 0.2 } as const;
const scanV: Variants = { hidden: { top: "0%", opacity: 0 }, show: { top: ["0%", "100%"], opacity: [0, 1, 1, 0], transition: { duration: 0.6, ease: "easeInOut", times: [0, 0.1, 0.85, 1] } } };

/**
 * Bölüm girişi: önce ince turuncu "HUD tarama" çizgisi yukarıdan aşağı süpürür,
 * ardından içerik blur(8px)→0, y 60→0, opacity 0→1 ile netleşir. Bir kez.
 */
export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className="relative">
      <m.div aria-hidden className="hud-scan pointer-events-none absolute inset-0 z-20" initial="hidden" whileInView="show" viewport={VIEW}>
        <m.span className="hud-scanline absolute inset-x-0 block" variants={scanV} />
      </m.div>
      <m.div className={className} data-motion="whileInView"
        initial={{ opacity: 0, y: 60, filter: "blur(8px)" }} whileInView={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        viewport={VIEW} transition={{ duration: 0.75, ease: EASE, delay: 0.3 }}>
        {children}
      </m.div>
    </div>
  );
}

/** Başlık: görünür olunca harfler kısa bir "scramble" aşamasından geçip yerine oturur (bir kez). Ekran okuyucu gerçek metni okur. */
const GLYPHS = "ABCDEFGHIJKLMNOPRSTUVYZ0123456789#%&@$<>/\\[]{}=+*";
export function ScrambleText({ text, duration = 520 }: { text: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(text);
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReduced()) return;
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      el.dataset.scramble = "playing";
      const t0 = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - t0) / duration);
        const fixed = Math.floor(p * text.length);
        setShown(text.split("").map((ch, i) => (i < fixed || ch === " " ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0])).join(""));
        if (p < 1) raf = requestAnimationFrame(tick);
        else { setShown(text); el.dataset.scramble = "done"; }
      };
      // bölüm içeriği HUD taramasından sonra belirdiği için kısa gecikme
      window.setTimeout(() => { raf = requestAnimationFrame(tick); }, 320);
    }, { threshold: 0.6 });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [text, duration]);
  return (
    <span ref={ref}>
      <span className="sr-only">{text}</span>
      <span aria-hidden data-scramble-text>{shown}</span>
    </span>
  );
}

const listV: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.1, delayChildren: 0.35 } } };
const itemV: Variants = { hidden: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE } } };

/** Kart grid'i: kartlar ~0,1 sn arayla sırayla belirir */
export function StaggerList({ children, as = "ul", ...rest }: { children: ReactNode; as?: "ul" | "ol" } & Omit<ComponentProps<"ul">, "ref" | "children">) {
  const Tag = as === "ol" ? m.ol : m.ul;
  return (
    <Tag {...(rest as object)} data-motion="stagger" variants={listV} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.15 }}>
      {children}
    </Tag>
  );
}

/**
 * Kart: stagger öğesi. `tilt` verilirse fare konumuna göre hafif 3B eğilir (rotateX/rotateY, en fazla 8°)
 * ve kenarında turuncu "glow border" belirir. Dokunmatikte ve "hareketi azalt"ta eğilme yok.
 */
export function StaggerItem({ children, tilt, className, ...rest }: { children: ReactNode; tilt?: boolean } & Omit<ComponentProps<"li">, "ref" | "children">) {
  const reduce = useReducedMotion();
  const rx = useMotionValue(0), ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 220, damping: 18 }), sry = useSpring(ry, { stiffness: 220, damping: 18 });
  const on = tilt && !reduce;
  const move = (e: RPointerEvent<HTMLLIElement>) => {
    if (!on || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
    ry.set(px * 16); rx.set(-py * 16);
    e.currentTarget.style.setProperty("--gx", `${(px + 0.5) * 100}%`);
    e.currentTarget.style.setProperty("--gy", `${(py + 0.5) * 100}%`);
  };
  const leave = () => { rx.set(0); ry.set(0); };
  return (
    <m.li {...(rest as object)} data-motion="item" data-tilt={tilt ? "" : undefined} variants={itemV}
      className={(tilt ? "fx-card " : "") + (className ?? "")}
      style={on ? { rotateX: srx, rotateY: sry, transformPerspective: 900 } : undefined}
      onPointerMove={on ? move : undefined} onPointerLeave={on ? leave : undefined}>
      {children}
    </m.li>
  );
}

/** CTA bağlantısı: hover'da büyür, tıklamada küçülür. `glow`: sürekli yavaş nefes alan turuncu halka (CSS, ~2,5 sn). */
export function CtaLink({ children, glow, className, ...rest }: { children: ReactNode; glow?: boolean } & Omit<ComponentProps<"a">, "ref" | "children">) {
  return (
    <m.a {...(rest as object)} className={(glow ? "cta-glow " : "") + (className ?? "")} data-cta
      whileHover={{ scale: glow ? 1.05 : 1.03 }} whileTap={{ scale: 0.97 }} transition={{ duration: 0.15, ease: EASE }}>
      {children}
    </m.a>
  );
}

/** Hero logosu için hafif parallax */
export function Parallax({ children, className, distance = 24 }: { children: ReactNode; className?: string; distance?: number }) {
  const reduce = useReducedMotion();
  const { scrollY } = useScroll();
  const y = useTransform(scrollY, [0, 600], [0, reduce ? 0 : distance], { clamp: true });
  return <m.div className={className} style={{ y }} data-parallax>{children}</m.div>;
}

/**
 * Dekoratif sinyal dalgası, 3 derinlik katmanı: arkadaki büyük ve soluk katman yavaş, öndeki küçük ve parlak katman hızlı
 * kayar (gözle görülür derinlik). Ekran okuyuculardan gizli.
 */
export function ParallaxWaves({ src, width, height, className }: { src: string; width: number; height: number; className?: string }) {
  const reduce = useReducedMotion();
  const { scrollY } = useScroll();
  const k = reduce ? 0 : 1;
  const yBack = useTransform(scrollY, [0, 800], [0, -60 * k]);
  const yMid = useTransform(scrollY, [0, 800], [0, -170 * k]);
  const yFront = useTransform(scrollY, [0, 800], [0, -320 * k]);
  const xFront = useTransform(scrollY, [0, 800], [0, -80 * k]);
  const layers = [
    { y: yBack, x: undefined, cls: "scale-[1.35] opacity-[0.10]", key: "back" },
    { y: yMid, x: undefined, cls: "translate-y-6 scale-110 opacity-[0.16]", key: "mid" },
    { y: yFront, x: xFront, cls: "translate-y-12 opacity-[0.24]", key: "front" },
  ];
  return (
    <div aria-hidden className={"pointer-events-none relative select-none " + (className ?? "")} data-waves>
      {layers.map((l, i) => (
        <m.div key={l.key} style={{ y: l.y, x: l.x }} data-parallax data-wave-layer={l.key}
          className={i === 0 ? "relative" : "absolute inset-x-0 top-0"}>
          {/* eslint-disable-next-line @next/next/no-img-element -- dekoratif, optimize edilmeyen yerel SVG */}
          <img src={src} alt="" aria-hidden width={width} height={height} className={"block h-auto w-full " + l.cls} data-illustration="dalga" />
        </m.div>
      ))}
    </div>
  );
}

/** Kaydırıldıkça şeffaftan koyu, buzlu cama (backdrop blur) dönüşen; alt çizgi ve gölge kazanan üst bar */
export function StickyHeader({ children, className }: { children: ReactNode; className?: string }) {
  const { scrollY } = useScroll();
  const backgroundColor = useTransform(scrollY, [0, 90], ["rgba(7,7,7,0)", "rgba(7,7,7,0.72)"]);
  const borderBottomColor = useTransform(scrollY, [0, 90], ["rgba(255,122,26,0)", "rgba(255,122,26,0.22)"]);
  const boxShadow = useTransform(scrollY, [0, 90], ["0 6px 18px rgba(0,0,0,0)", "0 6px 24px rgba(0,0,0,0.5)"]);
  const backdropFilter = useTransform(scrollY, [0, 90], ["blur(0px) saturate(100%)", "blur(14px) saturate(140%)"]);
  return (
    <m.header className={"sticky top-0 z-40 border-b " + (className ?? "")}
      style={{ backgroundColor, borderBottomColor, boxShadow, backdropFilter, WebkitBackdropFilter: backdropFilter }} data-sticky-header>
      {children}
    </m.header>
  );
}

/** Görünür olunca 0'dan değere sayar; her artışta sayının çevresinde kısa bir turuncu glow patlar. */
export function CountUp({ value, duration = 1200 }: { value: number; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const num = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState(value);
  const last = useRef(value);
  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReduced()) return;
    let raf = 0;
    const run = () => {
      const t0 = performance.now();
      const step = (t: number) => {
        const p = Math.min(1, (t - t0) / duration);
        setN(Math.round(value * (1 - Math.pow(1 - p, 3))));
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    setN(0);
    last.current = 0;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); run(); } }, { threshold: 0.6 });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [value, duration]);
  useEffect(() => {
    if (n > last.current && num.current && !prefersReduced()) {
      num.current.animate(
        [{ boxShadow: "0 0 0 0 rgba(255,122,26,0.75)" }, { boxShadow: "0 0 16px 7px rgba(255,122,26,0)" }],
        { duration: 420, easing: "ease-out" },
      );
      num.current.dataset.pulses = String(Number(num.current.dataset.pulses ?? 0) + 1);
    }
    last.current = n;
  }, [n]);
  return (
    <span ref={ref} data-countup={value}>
      <span ref={num} aria-hidden className="inline-block min-w-[1.6em] rounded-md bg-glow px-1 text-center font-display font-semibold tabular-nums text-accent">{n}</span>
      <span className="sr-only">{value}</span>
    </span>
  );
}

/**
 * Satır içi SVG'nin çizgilerini ekrana ilk girdiğinde "elle çiziliyor" gibi gösterir (bir kez).
 * Çizim bitince en uzun 2 yolun üzerinde sürekli dolaşan küçük parlak bir "sinyal nabzı" noktası başlar
 * (yalnızca görsel ekrandayken çalışır). Arka plan ızgarası (#2a2a2a) ve kesikli çizgiler çizilmez.
 */
export function DrawSvg({ markup, className, "data-illustration": name }: { markup: string; className?: string; "data-illustration"?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    const svg = root?.querySelector("svg");
    if (!root || !svg || prefersReduced()) return;
    const NS = "http://www.w3.org/2000/svg";
    const timers: number[] = [];
    let pulseRaf = 0, pulseOn = false;
    const isGrid = (n: Element) => (n.getAttribute("stroke") ?? "").toLowerCase() === "#2a2a2a";
    const shapes = [...svg.querySelectorAll<SVGGeometryElement>("path,line,polyline,polygon,circle,ellipse,rect")];
    const draw = shapes.filter((n) => {
      const s = n.getAttribute("stroke");
      return s && s !== "none" && !isGrid(n) && !n.getAttribute("stroke-dasharray");
    });

    // --- sinyal nabzı ---
    const startPulse = () => {
      const tracks = [...svg.querySelectorAll<SVGPathElement>("path")].filter((p) => !isGrid(p) && p.getAttribute("stroke") && p.getAttribute("stroke") !== "none")
        .map((p) => ({ p, len: p.getTotalLength() })).filter((t) => t.len > 40).sort((a, b) => b.len - a.len).slice(0, 2);
      if (!tracks.length) return;
      const dots = tracks.map(() => {
        const g = document.createElementNS(NS, "g");
        g.setAttribute("data-pulse-dot", "");
        g.setAttribute("pointer-events", "none");
        for (const [r, o] of [[9, 0.18], [5, 0.35], [2.6, 1]] as const) {
          const c = document.createElementNS(NS, "circle");
          c.setAttribute("r", String(r)); c.setAttribute("fill", r < 3 ? "#ffd9b8" : "#ff7a1a"); c.setAttribute("opacity", String(o));
          g.appendChild(c);
        }
        svg.appendChild(g);
        return g;
      });
      const t0 = performance.now();
      const loop = (t: number) => {
        tracks.forEach(({ p, len }, i) => {
          const pr = (((t - t0) / 2600 + i * 0.5) % 1);
          const pt = p.getPointAtLength(pr * len);
          dots[i].setAttribute("transform", `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)})`);
          dots[i].setAttribute("opacity", String(Math.sin(pr * Math.PI).toFixed(2)));
        });
        if (pulseOn) pulseRaf = requestAnimationFrame(loop);
      };
      // yalnızca görsel ekrandayken çalışır
      const vis = new IntersectionObserver(([e]) => {
        pulseOn = e.isIntersecting;
        cancelAnimationFrame(pulseRaf);
        if (pulseOn) pulseRaf = requestAnimationFrame(loop);
      });
      vis.observe(root);
      cleanups.push(() => { vis.disconnect(); cancelAnimationFrame(pulseRaf); dots.forEach((d) => d.remove()); });
      root.dataset.pulse = "on";
    };
    const cleanups: (() => void)[] = [];

    const r = root.getBoundingClientRect();
    if (r.top < window.innerHeight && r.bottom > 0) {
      root.dataset.drawn = "skip";
      startPulse();
      return () => cleanups.forEach((f) => f());
    }

    const fade = [...svg.querySelectorAll<SVGElement>("path,line,polyline,polygon,circle,ellipse,rect,text")]
      .filter((n) => !isGrid(n) && !draw.includes(n as SVGGeometryElement));
    draw.forEach((n, i) => {
      n.setAttribute("pathLength", "1");
      Object.assign(n.style, { strokeDasharray: "1", strokeDashoffset: "1", transition: `stroke-dashoffset 1.1s ease-out ${Math.min(i * 0.035, 0.9)}s` });
    });
    fade.forEach((n) => Object.assign(n.style, { opacity: "0", transition: "opacity 0.6s ease-out 0.8s" }));
    root.dataset.drawn = "pending";

    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      root.dataset.drawn = "playing";
      draw.forEach((n) => { n.style.strokeDashoffset = "0"; });
      fade.forEach((n) => { n.style.opacity = ""; });
      // Bittikten sonra satır içi stiller temizlenir (orijinal görünüm birebir kalır), nabız başlar
      timers.push(window.setTimeout(() => {
        draw.forEach((n) => { n.removeAttribute("pathLength"); n.style.removeProperty("stroke-dasharray"); n.style.removeProperty("stroke-dashoffset"); n.style.removeProperty("transition"); });
        fade.forEach((n) => n.style.removeProperty("transition"));
        root.dataset.drawn = "done";
        startPulse();
      }, 2600));
    }, { threshold: 0.3 });
    io.observe(root);
    return () => { io.disconnect(); timers.forEach(clearTimeout); cleanups.forEach((f) => f()); };
  }, []);
  return <div ref={ref} className={className} data-illustration={name} dangerouslySetInnerHTML={{ __html: markup }} />;
}
