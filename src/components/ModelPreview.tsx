"use client";
import dynamic from "next/dynamic";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { Box } from "lucide-react";
import { signedUrl } from "@/lib/storage";
import { Spinner } from "./ui";

const ModelViewer = dynamic(() => import("./ModelViewer"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center"><Spinner /></div>,
});

class ErrorBoundary extends Component<{ children: ReactNode }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() { return { err: true }; }
  render() {
    if (this.state.err) return <div className="flex h-full items-center justify-center p-2 text-center text-xs text-red-600">Model açılamadı (GLTF ise tek dosya / GLB olarak yükleyin)</div>;
    return this.props.children;
  }
}

/**
 * Özel bucket'taki modeli imzalı URL ile gösterir.
 * lazy=true ise sadece ekranda görünürken WebGL bağlamı açar (kart listesinde tarayıcı sınırını aşmamak için).
 */
export function ModelPreview({
  path,
  format,
  lazy = false,
  autoRotate = false,
  interactive = true,
  className = "h-48",
}: {
  path: string | null;
  format: "glb" | "gltf" | "stl" | null;
  lazy?: boolean;
  autoRotate?: boolean;
  interactive?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(!lazy);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!lazy || !ref.current) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: "100px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [lazy]);

  useEffect(() => {
    if (!path || !visible || url) return;
    signedUrl("models", path).then(setUrl);
  }, [path, visible, url]);

  return (
    <div ref={ref} className={`relative overflow-hidden rounded-md bg-slate-100 ${className}`}>
      {!path || !format ? (
        <div className="flex h-full flex-col items-center justify-center gap-1 text-slate-400">
          <Box size={28} strokeWidth={1.25} />
          <span className="text-xs">3D model yok</span>
        </div>
      ) : visible && url ? (
        <ErrorBoundary key={url}>
          <ModelViewer url={url} format={format} autoRotate={autoRotate} interactive={interactive} />
        </ErrorBoundary>
      ) : (
        <div className="flex h-full items-center justify-center"><Spinner /></div>
      )}
    </div>
  );
}
