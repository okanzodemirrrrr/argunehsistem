"use client";
/*
 * Hero arka planı: dönen radar taraması + fareye tepki veren sinyal ağı (react-three-fiber).
 * Yalnızca masaüstünde, sayfa açıldıktan sonra tembel yüklenir (HeroBackdrop). Veri okumaz.
 * - frameloop: hero ekranda değilse "never" (GPU/CPU boşa çalışmaz)
 * - PerformanceMonitor (drei): FPS düşerse onDecline → sade CSS sürümüne geçilir
 */
import { useEffect, useMemo, useRef, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PerformanceMonitor } from "@react-three/drei";
import * as THREE from "three";

const ORANGE = new THREE.Color("#ff7a1a");

/** Tam ekran düzlemde radar: halkalar + arkasında iz bırakan dönen tarama */
function Radar() {
  const mat = useRef<THREE.ShaderMaterial>(null);
  const { viewport } = useThree();
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uAspect: { value: 1 }, uColor: { value: ORANGE } }), []);
  useFrame((_, dt) => {
    if (!mat.current) return;
    mat.current.uniforms.uTime.value += dt;
    mat.current.uniforms.uAspect.value = viewport.width / viewport.height;
  });
  return (
    <mesh position={[0, 0, -1]}>
      <planeGeometry args={[viewport.width, viewport.height]} />
      <shaderMaterial ref={mat} transparent depthWrite={false} blending={THREE.AdditiveBlending} uniforms={uniforms}
        vertexShader={`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`}
        fragmentShader={`
          varying vec2 vUv; uniform float uTime; uniform float uAspect; uniform vec3 uColor;
          void main(){
            vec2 p = (vUv - vec2(0.5, 0.42)) * vec2(uAspect, 1.0) * 2.0;
            float r = length(p);
            float a = atan(p.y, p.x);
            float sweep = mod(-uTime * 0.9, 6.28318);
            float d = mod(a - sweep + 6.28318, 6.28318);          // taramanın arkasındaki açı
            float trail = exp(-d * 2.6) * smoothstep(1.35, 0.15, r);
            float beam = smoothstep(0.035, 0.0, d) * smoothstep(1.4, 0.05, r);
            float rings = smoothstep(0.012, 0.0, abs(fract(r * 3.2) - 0.5) - 0.488) * smoothstep(1.45, 0.2, r) * 0.22;
            float cross = (smoothstep(0.004, 0.0, abs(p.x)) + smoothstep(0.004, 0.0, abs(p.y))) * smoothstep(1.4, 0.0, r) * 0.12;
            float alpha = trail * 0.2 + beam * 0.5 + rings + cross;
            gl_FragColor = vec4(uColor, alpha * 0.7);
          }`} />
    </mesh>
  );
}

/** Sabit tohumlu rastgele sayı üreteci (render saf kalsın; her açılışta aynı başlangıç dağılımı) */
function seeded(seed: number) {
  let t = seed >>> 0;
  return () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}
function initialNetwork(count: number, W: number, H: number, maxLinks: number) {
  const rnd = seeded(20251216);
  const pos = new Float32Array(count * 3), vel = new Float32Array(count * 3), size = new Float32Array(count), glow = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rnd() - 0.5) * W; pos[i * 3 + 1] = (rnd() - 0.5) * H;
    const sp = 0.05 + rnd() * 0.12, ang = rnd() * Math.PI * 2;
    vel[i * 3] = Math.cos(ang) * sp; vel[i * 3 + 1] = Math.sin(ang) * sp;
    size[i] = 3 + rnd() * 3;
  }
  return { pos, vel, size, glow, line: new Float32Array(maxLinks * 6), lineAlpha: new Float32Array(maxLinks * 2) };
}

/** Yavaş hareket eden düğümler + yakın düğümler arası çizgiler; fareye yakın düğümler büyür ve parlar */
function Network({ count, mouse }: { count: number; mouse: MutableRefObject<{ x: number; y: number; active: boolean }> }) {
  const { viewport } = useThree();
  const W = viewport.width, H = viewport.height;
  const maxLinks = count * 6;
  const init = useMemo(() => initialNetwork(count, W, H, maxLinks), [count, W, H, maxLinks]);

  const pts = useRef<THREE.Points>(null);
  const lines = useRef<THREE.LineSegments>(null);
  const linkDist = Math.min(W, H) * 0.22;

  useFrame((_, dtRaw) => {
    if (!pts.current || !lines.current) return;
    // Kare başına güncelleme doğrudan GPU tamponları üzerinde (React durumuna dokunmaz)
    const pa = pts.current.geometry.attributes, la = lines.current.geometry.attributes;
    const pos = pa.position.array as Float32Array, vel = pa.aVel.array as Float32Array, glow = pa.aGlow.array as Float32Array;
    const line = la.position.array as Float32Array, lineAlpha = la.aAlpha.array as Float32Array;
    const dt = Math.min(dtRaw, 0.05);
    const mx = mouse.current.x * W / 2, my = mouse.current.y * H / 2, mOn = mouse.current.active;
    for (let i = 0; i < count; i++) {
      let x = pos[i * 3] + vel[i * 3] * dt, y = pos[i * 3 + 1] + vel[i * 3 + 1] * dt;
      if (x < -W / 2 || x > W / 2) { vel[i * 3] *= -1; x = Math.max(-W / 2, Math.min(W / 2, x)); }
      if (y < -H / 2 || y > H / 2) { vel[i * 3 + 1] *= -1; y = Math.max(-H / 2, Math.min(H / 2, y)); }
      pos[i * 3] = x; pos[i * 3 + 1] = y;
      const target = mOn ? Math.max(0, 1 - Math.hypot(x - mx, y - my) / (linkDist * 1.2)) : 0;
      glow[i] += (target - glow[i]) * Math.min(1, dt * 8);
    }
    let n = 0;
    for (let i = 0; i < count && n < maxLinks; i++) {
      for (let j = i + 1; j < count && n < maxLinks; j++) {
        const dx = pos[i * 3] - pos[j * 3], dy = pos[i * 3 + 1] - pos[j * 3 + 1];
        const d = Math.hypot(dx, dy);
        if (d < linkDist) {
          line.set([pos[i * 3], pos[i * 3 + 1], 0, pos[j * 3], pos[j * 3 + 1], 0], n * 6);
          const a = (1 - d / linkDist) * (0.35 + Math.max(glow[i], glow[j]) * 0.65);
          lineAlpha[n * 2] = a; lineAlpha[n * 2 + 1] = a;
          n++;
        }
      }
    }
    pa.position.needsUpdate = true; pa.aGlow.needsUpdate = true;
    la.position.needsUpdate = true; la.aAlpha.needsUpdate = true;
    lines.current.geometry.setDrawRange(0, n * 2);
  });

  const dpr = useThree((s) => s.viewport.dpr);
  return (
    <>
      <lineSegments ref={lines} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[init.line, 3]} />
          <bufferAttribute attach="attributes-aAlpha" args={[init.lineAlpha, 1]} />
        </bufferGeometry>
        <shaderMaterial transparent depthWrite={false} blending={THREE.AdditiveBlending} uniforms={{ uColor: { value: ORANGE } }}
          vertexShader={`attribute float aAlpha; varying float vA; void main(){ vA = aAlpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`}
          fragmentShader={`uniform vec3 uColor; varying float vA; void main(){ gl_FragColor = vec4(uColor, vA * 0.45); }`} />
      </lineSegments>
      <points ref={pts} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[init.pos, 3]} />
          <bufferAttribute attach="attributes-aVel" args={[init.vel, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[init.size, 1]} />
          <bufferAttribute attach="attributes-aGlow" args={[init.glow, 1]} />
        </bufferGeometry>
        <shaderMaterial transparent depthWrite={false} blending={THREE.AdditiveBlending} uniforms={{ uColor: { value: ORANGE }, uDpr: { value: dpr } }}
          vertexShader={`attribute float aSize; attribute float aGlow; uniform float uDpr; varying float vG;
            void main(){ vG = aGlow; gl_PointSize = (aSize + aGlow * 9.0) * uDpr; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`}
          fragmentShader={`uniform vec3 uColor; varying float vG;
            void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); a = a * a;
              gl_FragColor = vec4(mix(uColor, vec3(1.0, 0.9, 0.75), vG * 0.6), a * (0.55 + vG * 0.45)); }`} />
      </points>
    </>
  );
}

export default function HeroScene({ active, nodes, onCreated, onDecline }: {
  active: boolean; nodes: number; onCreated: () => void; onDecline: () => void;
}) {
  const mouse = useRef({ x: 0, y: 0, active: false });
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Canvas içerik altında (pointer-events: none); fare konumu pencereden okunur
    const onMove = (e: PointerEvent) => {
      const r = wrap.current?.getBoundingClientRect();
      if (!r) return;
      const inside = e.clientY >= r.top && e.clientY <= r.bottom;
      mouse.current = { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -(((e.clientY - r.top) / r.height) * 2 - 1), active: inside };
    };
    const onLeave = () => { mouse.current.active = false; };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => { window.removeEventListener("pointermove", onMove); document.removeEventListener("pointerleave", onLeave); };
  }, []);
  return (
    <div ref={wrap} className="absolute inset-0">
      <Canvas orthographic camera={{ zoom: 100, position: [0, 0, 5] }} dpr={[1, 1.5]} frameloop={active ? "always" : "never"}
        gl={{ antialias: false, alpha: true, powerPreference: "low-power" }} onCreated={onCreated} data-hero-canvas>
        <PerformanceMonitor bounds={() => [38, 60]} flipflops={2} onDecline={onDecline} onFallback={onDecline}>
          <Radar />
          <Network count={nodes} mouse={mouse} />
        </PerformanceMonitor>
      </Canvas>
    </div>
  );
}
