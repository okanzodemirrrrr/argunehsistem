"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Maximize2 } from "lucide-react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { Spinner } from "@/components/ui";

const clamp = (z: number) => Math.min(4, Math.max(0.4, z));

/**
 * Sayfa içi PDF görüntüleyici (pdf.js): sayfa gezinme, yakınlaştırma, genişliğe sığdırma.
 * Dokunmatikte iki parmakla yakınlaştırma görüntüleyicinin içinde çalışır (sayfa yakınlaşmaz);
 * masaüstünde Ctrl + tekerlek.
 */
export default function PdfViewer({ url }: { url: string }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1); // 1 = genişliğe sığdır
  const [gesture, setGesture] = useState(1);
  const [err, setErr] = useState("");
  const [pageInput, setPageInput] = useState("1");
  const task = useRef<RenderTask | null>(null);

  useEffect(() => {
    let alive = true;
    let doc: PDFDocumentProxy | null = null;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        doc = await pdfjs.getDocument({ url }).promise;
        if (alive) { setPdf(doc); setPage(1); }
      } catch (e) { if (alive) setErr("PDF açılamadı: " + (e as Error).message); }
    })();
    return () => { alive = false; doc?.destroy(); };
  }, [url]);

  const render = useCallback(async () => {
    if (!pdf || !canvas.current || !box.current) return;
    const p = await pdf.getPage(page);
    const base = p.getViewport({ scale: 1 });
    const fit = (box.current.clientWidth - 16) / base.width;
    const vp = p.getViewport({ scale: fit * zoom });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const c = canvas.current;
    c.width = Math.floor(vp.width * dpr);
    c.height = Math.floor(vp.height * dpr);
    c.style.width = `${Math.floor(vp.width)}px`;
    c.style.height = `${Math.floor(vp.height)}px`;
    task.current?.cancel();
    const t = p.render({ canvas: c, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
    task.current = t;
    try { await t.promise; } catch { /* iptal edilen eski çizim */ }
  }, [pdf, page, zoom]);

  useEffect(() => { render(); }, [render]);
  useEffect(() => { setPageInput(String(page)); }, [page]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => render());
    ro.observe(el);
    return () => ro.disconnect();
  }, [render]);

  // İki parmakla yakınlaştırma (pointer olayları) + Ctrl/⌘ + tekerlek
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const startDist = useRef(0);
  const dist = () => { const [a, b] = Array.from(pointers.current.values()); return Math.hypot(a.x - b.x, a.y - b.y); };
  const onDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) startDist.current = dist();
  };
  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && startDist.current) setGesture(clamp(zoom * (dist() / startDist.current)) / zoom);
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2 && startDist.current) {
      startDist.current = 0;
      setZoom((z) => clamp(z * gesture));
      setGesture(1);
    }
  };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZoom((z) => clamp(z * (e.deltaY < 0 ? 1.1 : 0.9))); } };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const n = pdf?.numPages ?? 0;
  const go = (p: number) => setPage(Math.min(n, Math.max(1, p)));
  const btn = "flex h-11 w-11 items-center justify-center rounded-md text-ink ring-1 ring-line hover:bg-surface-2 disabled:opacity-40 sm:h-9 sm:w-9";

  if (err) return <p className="rounded-md bg-err/10 p-3 text-sm text-err" data-testid="pdf-error">{err}</p>;
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface" data-testid="pdf-viewer">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-surface-2 p-2">
        <button className={btn} onClick={() => go(page - 1)} disabled={page <= 1} aria-label="Önceki sayfa" data-testid="pdf-prev"><ChevronLeft size={16} /></button>
        <form onSubmit={(e) => { e.preventDefault(); go(Number(pageInput) || 1); }} className="flex items-center gap-1 text-sm text-ink-muted">
          <input value={pageInput} onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ""))} inputMode="numeric" aria-label="Sayfa numarası"
            className="h-11 w-12 rounded-md border border-line bg-field text-center text-ink sm:h-9" />
          <span data-testid="pdf-pages">/ {n || "…"}</span>
        </form>
        <button className={btn} onClick={() => go(page + 1)} disabled={page >= n} aria-label="Sonraki sayfa" data-testid="pdf-next"><ChevronRight size={16} /></button>
        <span className="mx-1 h-6 w-px bg-line-strong" />
        <button className={btn} onClick={() => setZoom((z) => clamp(z / 1.25))} aria-label="Uzaklaştır"><ZoomOut size={16} /></button>
        <span className="w-12 text-center text-xs tabular-nums text-ink-muted" data-testid="pdf-zoom">%{Math.round(zoom * gesture * 100)}</span>
        <button className={btn} onClick={() => setZoom((z) => clamp(z * 1.25))} aria-label="Yakınlaştır" data-testid="pdf-zoom-in"><ZoomIn size={16} /></button>
        <button className={btn} onClick={() => setZoom(1)} aria-label="Genişliğe sığdır"><Maximize2 size={16} /></button>
      </div>
      <div ref={box} className="relative max-h-[78vh] min-h-64 overflow-auto bg-canvas p-2" style={{ touchAction: "pan-x pan-y" }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onUp}>
        {!pdf && <div className="flex justify-center p-10"><Spinner /></div>}
        <div style={{ transform: gesture !== 1 ? `scale(${gesture})` : undefined, transformOrigin: "top left" }} className="mx-auto w-fit">
          <canvas ref={canvas} className="block shadow" data-testid="pdf-canvas" aria-label={`PDF sayfa ${page}`} />
        </div>
      </div>
    </div>
  );
}
