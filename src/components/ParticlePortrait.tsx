import { Component, ReactNode, useEffect, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { SilverParticleScene } from './SilverParticleScene';

interface PointerState {
  nx: number;
  ny: number;
  active: number;
  clicked: number;
  clickNx: number;
  clickNy: number;
}

interface ParticlePortraitProps {
  pointerRef: React.MutableRefObject<PointerState>;
  scrollScatterRef: React.MutableRefObject<number>;
  onReady?: () => void;
}

function hasWebGLSupport(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

class WebGLErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

function StaticFallback() {
  return (
    <div className="pointer-events-none absolute inset-0 flex items-end justify-center overflow-hidden">
      <div className="relative h-[86%] aspect-[912/799] max-w-[106%]">
        <img
          src="/assets/portrait_rim.png"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full scale-[1.08] object-contain opacity-80 mix-blend-screen blur-md"
        />
        <img
          src="/assets/portrait.png"
          alt="Varshan portrait"
          className="relative h-full w-full object-contain object-bottom drop-shadow-[0_0_24px_rgba(220,232,255,0.6)]"
        />
      </div>
    </div>
  );
}

export function ParticlePortrait({ pointerRef, scrollScatterRef, onReady }: ParticlePortraitProps) {
  const [supported, setSupported] = useState(true);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    setSupported(hasWebGLSupport());
  }, []);

  if (!supported || contextLost) {
    return <StaticFallback />;
  }

  return (
    <WebGLErrorBoundary fallback={<StaticFallback />}>
      <div className="pointer-events-none absolute inset-0 z-10">
        <Canvas
          camera={{ position: [0, 0, 2.2], fov: 38, near: 0.1, far: 20 }}
          dpr={[1, 2]}
          gl={{
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.NoToneMapping,
            outputColorSpace: THREE.SRGBColorSpace,
          }}
          style={{ width: '100%', height: '100%', background: 'transparent' }}
          onCreated={({ gl }) => {
            const canvas = gl.domElement;
            const handleLost = (e: Event) => {
              e.preventDefault();
              setContextLost(true);
            };
            const handleRestored = () => {
              setContextLost(false);
            };
            canvas.addEventListener('webglcontextlost', handleLost, false);
            canvas.addEventListener('webglcontextrestored', handleRestored, false);
          }}
        >
          <SilverParticleScene
            pointerRef={pointerRef}
            scrollScatterRef={scrollScatterRef}
            onReady={onReady}
          />
        </Canvas>
      </div>
    </WebGLErrorBoundary>
  );
}
