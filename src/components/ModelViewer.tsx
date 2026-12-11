"use client";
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
      <meshStandardMaterial color="#94a3b8" metalness={0.3} roughness={0.5} side={THREE.DoubleSide} />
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
      <color attach="background" args={["#f1f5f9"]} />
      <ambientLight intensity={0.6} />
      <directionalLight position={[5, 8, 5]} intensity={1.2} />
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
