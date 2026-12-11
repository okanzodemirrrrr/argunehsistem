"use client";
import { themeColor } from "@/lib/theme";
import { Suspense, useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useLoader, useThree } from "@react-three/fiber";
import { Center, Environment, OrbitControls, useGLTF } from "@react-three/drei";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import * as THREE from "three";

/** Modeli en büyük boyutu 2 birim olacak şekilde ölçekler (her model aynı kadrajda görünsün) */
function Normalize({ children }: { children: React.ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const invalidate = useThree((st) => st.invalidate);
  useLayoutEffect(() => {
    const g = ref.current;
    if (!g) return;
    g.scale.setScalar(1);
    const box = new THREE.Box3().setFromObject(g);
    const size = box.getSize(new THREE.Vector3());
    const max = Math.max(size.x, size.y, size.z);
    if (max > 0 && Number.isFinite(max)) g.scale.setScalar(2 / max);
    invalidate();
  });
  return <group ref={ref}>{children}</group>;
}

function Gltf({ url }: { url: string }) {
  const { scene } = useGLTF(url);
  const clone = useMemo(() => scene.clone(true), [scene]);
  return <primitive object={clone} />;
}

function Stl({ url }: { url: string }) {
  const geom = useLoader(STLLoader, url);
  useMemo(() => geom.computeVertexNormals(), [geom]);
  return (
    <mesh geometry={geom} rotation={[-Math.PI / 2, 0, 0]}>
      <meshStandardMaterial color={themeColor("ink-muted", "#9a9488")} metalness={0.3} roughness={0.5} side={THREE.DoubleSide} />
    </mesh>
  );
}

export default function ModelViewer({
  url,
  format,
  autoRotate = false,
  interactive = true,
}: {
  url: string;
  format: "glb" | "gltf" | "stl";
  autoRotate?: boolean;
  interactive?: boolean;
}) {
  return (
    <Canvas
      frameloop={autoRotate ? "always" : "demand"}
      camera={{ position: [3.2, 2.2, 3.2], fov: 40 }}
      dpr={[1, 1.5]}
      gl={{ preserveDrawingBuffer: false, antialias: true }}
    >
      <color attach="background" args={[themeColor("canvas", "#070707")]} />
      <gridHelper args={[8, 16, themeColor("ember", "#c2410c"), themeColor("line", "#2a2a2a")]} position={[0, -1.05, 0]} />
      <ambientLight intensity={0.55} />
      <directionalLight position={[5, 8, 5]} intensity={1.1} />
      <pointLight position={[-4, 3, -3]} intensity={18} color={themeColor("accent", "#ff7a1a")} />
      <Suspense fallback={null}>
        <Center>
          <Normalize>{format === "stl" ? <Stl url={url} /> : <Gltf url={url} />}</Normalize>
        </Center>
        <Environment preset="city" />
      </Suspense>
      <OrbitControls makeDefault autoRotate={autoRotate} autoRotateSpeed={1.5} enableZoom={interactive} enablePan={interactive} />
    </Canvas>
  );
}
