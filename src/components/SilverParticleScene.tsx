import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import gsap from 'gsap';
import { DISP_SIM_FRAG, SIM_VERT, VEL_SIM_FRAG } from '../shaders/particleSim';
import {
  AMBIENT_RENDER_FRAG,
  AMBIENT_RENDER_VERT,
  PARTICLE_RENDER_FRAG,
  PARTICLE_RENDER_VERT,
} from '../shaders/particleRender';
import {
  FALLBACK_PARTICLE_VERT,
  LAYER_VERT,
  OCCLUSION_CORE_FRAG,
  OCCLUSION_CORE_VERT,
  RIM_HALO_FRAG,
} from '../shaders/coreShaders';

interface ParticleCloudData {
  surfTotal: number;
  surfActive: number;
  texSize: number;
  ambCount: number;
  surfPos: Float32Array;
  surfAttr: Float32Array;
  surfNorm: Float32Array;
  ambPos: Float32Array;
  ambDir: Float32Array;
  ambStyle: Float32Array;
}

interface SilverParticleSceneProps {
  pointerRef: React.MutableRefObject<{
    nx: number;
    ny: number;
    active: number;
    clicked: number;
    clickNx: number;
    clickNy: number;
  }>;
  scrollScatterRef: React.MutableRefObject<number>;
  onReady?: () => void;
}

const PORTRAIT_ASPECT = 912 / 799; // exact cropped ratio (~1.14143)
const MAGIC_HEADER = 0x56415253; // "VARS"

const INTERACTION_RADIUS = 0.22;
const INTERACTION_STRENGTH = 1.0;
const RETURN_STRENGTH = 7.6;

function detectBestRTType(gl: THREE.WebGLRenderer): THREE.TextureDataType | null {
  const ctx = gl.getContext();
  if (gl.capabilities.isWebGL2) {
    if (ctx.getExtension('EXT_color_buffer_float')) {
      return THREE.FloatType;
    }
    if (ctx.getExtension('EXT_color_buffer_half_float')) {
      return THREE.HalfFloatType;
    }
    return THREE.HalfFloatType;
  }
  if (ctx.getExtension('OES_texture_float') && ctx.getExtension('WEBGL_color_buffer_float')) {
    return THREE.FloatType;
  }
  if (ctx.getExtension('OES_texture_half_float') && ctx.getExtension('EXT_color_buffer_half_float')) {
    return THREE.HalfFloatType;
  }
  return null;
}

function createSimTarget(size: number, type: THREE.TextureDataType): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(size, size, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    format: THREE.RGBAFormat,
    type,
    depthBuffer: false,
    stencilBuffer: false,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
  });
}

export function SilverParticleScene({
  pointerRef,
  onReady,
}: SilverParticleSceneProps) {
  const { gl, size, camera } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const [cloud, setCloud] = useState<ParticleCloudData | null>(null);
  const [textures, setTextures] = useState<{
    portrait: THREE.Texture;
    depth: THREE.Texture;
    rim: THREE.Texture;
  } | null>(null);

  const introRef = useRef(0);
  const smoothMouseRef = useRef(new THREE.Vector3(0, 0, 0));
  const prevMouseRef = useRef(new THREE.Vector3(0, 0, 0));
  const mouseVelRef = useRef(new THREE.Vector3(0, 0, 0));
  const mouseActiveRef = useRef(0);
  const ripplePosRef = useRef(new THREE.Vector3(0, 0, 0));
  const ripplePowerRef = useRef(0);
  const lastClickRef = useRef(0);
  const timeRef = useRef(0);

  // Reusable math temporaries — zero allocations inside animation loop
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const hitPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), []);
  const planeNormal = useMemo(() => new THREE.Vector3(0, 0, 1), []);
  const hitPoint = useMemo(() => new THREE.Vector3(), []);
  const ndcVec = useMemo(() => new THREE.Vector2(), []);
  const invMat = useMemo(() => new THREE.Matrix4(), []);

  // Load v2 two-system binary & portrait textures once
  useEffect(() => {
    let cancelled = false;
    const loader = new THREE.TextureLoader();

    Promise.all([
      fetch('/assets/particles.bin').then((r) => r.arrayBuffer()),
      loader.loadAsync('/assets/portrait.png'),
      loader.loadAsync('/assets/portrait_depth.png'),
      loader.loadAsync('/assets/portrait_rim.png'),
    ])
      .then(([buf, portraitTex, depthTex, rimTex]) => {
        if (cancelled) {
          portraitTex.dispose();
          depthTex.dispose();
          rimTex.dispose();
          return;
        }
        const header = new Uint32Array(buf, 0, 8);
        if (header[0] !== MAGIC_HEADER || header[1] !== 2) {
          throw new Error('Invalid particles.bin v2 header');
        }
        const surfTotal = header[2];
        const surfActive = header[3];
        const texSize = header[4];
        const ambCount = header[5];

        let offset = 32; // 8 uint32 bytes
        const surfLen = surfTotal * 4;
        const surfPos = new Float32Array(buf, offset, surfLen);
        offset += surfLen * 4;
        const surfAttr = new Float32Array(buf, offset, surfLen);
        offset += surfLen * 4;
        const surfNorm = new Float32Array(buf, offset, surfLen);
        offset += surfLen * 4;

        const ambLen = ambCount * 4;
        const ambPos = new Float32Array(buf, offset, ambLen);
        offset += ambLen * 4;
        const ambDir = new Float32Array(buf, offset, ambLen);
        offset += ambLen * 4;
        const ambStyle = new Float32Array(buf, offset, ambLen);

        portraitTex.colorSpace = THREE.NoColorSpace;
        portraitTex.minFilter = THREE.LinearFilter;
        portraitTex.magFilter = THREE.LinearFilter;
        depthTex.colorSpace = THREE.NoColorSpace;
        rimTex.colorSpace = THREE.NoColorSpace;

        setCloud({
          surfTotal,
          surfActive,
          texSize,
          ambCount,
          surfPos,
          surfAttr,
          surfNorm,
          ambPos,
          ambDir,
          ambStyle,
        });
        setTextures({ portrait: portraitTex, depth: depthTex, rim: rimTex });
      })
      .catch((err) => {
        console.error('Failed loading particle assets:', err);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      textures?.portrait.dispose();
      textures?.depth.dispose();
      textures?.rim.dispose();
    };
  }, [textures]);

  // Subtle fade-in settle — portrait is ALREADY formed & recognizable on frame 1!
  useEffect(() => {
    if (!cloud || !textures) return;
    onReady?.();

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      introRef.current = 1;
      return;
    }

    const proxy = { v: 0 };
    const tween = gsap.to(proxy, {
      v: 1,
      duration: 0.9,
      ease: 'power2.out',
      onUpdate: () => {
        introRef.current = proxy.v;
      },
    });
    return () => {
      tween.kill();
    };
  }, [cloud, textures, onReady]);

  // Exact responsive framing matching hero screenshot
  const framing = useMemo(() => {
    const persp = camera as THREE.PerspectiveCamera;
    const fovRad = THREE.MathUtils.degToRad(persp.fov || 38);
    const camZ = persp.position.z || 2.2;
    const visibleH = 2 * Math.tan(fovRad / 2) * camZ;
    const aspect = size.width / Math.max(1, size.height);
    const visibleW = visibleH * aspect;

    let portraitH = visibleH * 0.86;
    const maxPortraitW = visibleW * 1.06;
    if (portraitH * PORTRAIT_ASPECT > maxPortraitW) {
      portraitH = maxPortraitW / PORTRAIT_ASPECT;
    }

    const posY = -visibleH * 0.5 + portraitH * 0.5;
    const pxHeight = (portraitH / visibleH) * size.height;
    // Balanced bead size: crisp granular metallic texture without blobbing/overexposure
    const baseSize = THREE.MathUtils.clamp((pxHeight / 780) * 3.45, 2.0, 4.35);

    return {
      scale: portraitH,
      posY,
      baseSize,
    };
  }, [camera, size.width, size.height]);

  // Build independent SYSTEM A (Surface) + SYSTEM B (Ambient) GPU resources
  const gpu = useMemo(() => {
    if (!cloud || !textures) return null;

    const { surfTotal, texSize, ambCount, surfPos, surfAttr, surfNorm, ambPos, ambDir, ambStyle } = cloud;
    const rtType = detectBestRTType(gl);
    const useFBO = rtType !== null;

    // ---------- SYSTEM A: SURFACE PARTICLES (63,036 — 96.2%) ----------
    const surfGeo = new THREE.BufferGeometry();
    const dummyPos = new Float32Array(surfTotal * 3);
    const simUvs = new Float32Array(surfTotal * 2);

    for (let i = 0; i < surfTotal; i++) {
      dummyPos[i * 3] = surfPos[i * 4];
      dummyPos[i * 3 + 1] = surfPos[i * 4 + 1];
      dummyPos[i * 3 + 2] = surfPos[i * 4 + 2];
      simUvs[i * 2] = ((i % texSize) + 0.5) / texSize;
      simUvs[i * 2 + 1] = (Math.floor(i / texSize) + 0.5) / texSize;
    }

    surfGeo.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
    surfGeo.setAttribute('aSimUv', new THREE.BufferAttribute(simUvs, 2));
    surfGeo.setAttribute('aRestPos', new THREE.BufferAttribute(surfPos, 4));
    surfGeo.setAttribute('aAttr', new THREE.BufferAttribute(surfAttr, 4));
    surfGeo.setAttribute('aNorm', new THREE.BufferAttribute(surfNorm, 4));
    surfGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1.15);

    // ---------- SYSTEM B: AMBIENT SILHOUETTE PARTICLES (2,500 — 3.8%) ----------
    const ambGeo = new THREE.BufferGeometry();
    const ambDummyPos = new Float32Array(ambCount * 3);
    for (let i = 0; i < ambCount; i++) {
      ambDummyPos[i * 3] = ambPos[i * 4];
      ambDummyPos[i * 3 + 1] = ambPos[i * 4 + 1];
      ambDummyPos[i * 3 + 2] = ambPos[i * 4 + 2];
    }
    ambGeo.setAttribute('position', new THREE.BufferAttribute(ambDummyPos, 3));
    ambGeo.setAttribute('aAmbPos', new THREE.BufferAttribute(ambPos, 4));
    ambGeo.setAttribute('aAmbDir', new THREE.BufferAttribute(ambDir, 4));
    ambGeo.setAttribute('aAmbStyle', new THREE.BufferAttribute(ambStyle, 4));
    ambGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1.25);

    const ambMat = new THREE.ShaderMaterial({
      vertexShader: AMBIENT_RENDER_VERT,
      fragmentShader: AMBIENT_RENDER_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uBaseSize: { value: 3.2 },
        uIntro: { value: 0 },
        uMouse: { value: new THREE.Vector3(0, 0, 0) },
        uInteractionRadius: { value: INTERACTION_RADIUS },
        uMouseActive: { value: 0 },
      },
    });

    // Supporting Layers: Tight outer rim halo & permanent solid dark graphite undercoat
    const rimMat = new THREE.ShaderMaterial({
      vertexShader: LAYER_VERT,
      fragmentShader: RIM_HALO_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uRimTex: { value: textures.rim },
        uPortraitTex: { value: textures.portrait },
        uTime: { value: 0 },
        uIntro: { value: 0 },
        uMouseUv: { value: new THREE.Vector2(0.5, 0.5) },
        uMouseActive: { value: 0 },
      },
    });

    const coreMat = new THREE.ShaderMaterial({
      vertexShader: OCCLUSION_CORE_VERT,
      fragmentShader: OCCLUSION_CORE_FRAG,
      transparent: true,
      depthWrite: true,
      uniforms: {
        uDepthTex: { value: textures.depth },
        uPortraitTex: { value: textures.portrait },
        uIntro: { value: 0 },
      },
    });

    // Verify actual framebuffer completeness on this GPU/driver before trusting FBO ping-pong!
    let fboValid = false;
    if (useFBO) {
      const testRT = createSimTarget(16, rtType);
      const prev = gl.getRenderTarget();
      gl.setRenderTarget(testRT);
      const rawGl = gl.getContext();
      fboValid = rawGl.checkFramebufferStatus(rawGl.FRAMEBUFFER) === rawGl.FRAMEBUFFER_COMPLETE;
      gl.setRenderTarget(prev);
      testRT.dispose();
    }

    if (!fboValid || rtType === null) {
      const fallbackMat = new THREE.ShaderMaterial({
        vertexShader: FALLBACK_PARTICLE_VERT,
        fragmentShader: PARTICLE_RENDER_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.NormalBlending,
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
          uBaseSize: { value: 3.4 },
          uMouse: { value: new THREE.Vector3(0, 0, 0) },
          uMouseVelocity: { value: new THREE.Vector3(0, 0, 0) },
          uInteractionRadius: { value: INTERACTION_RADIUS },
          uInteractionStrength: { value: INTERACTION_STRENGTH },
          uReturnStrength: { value: RETURN_STRENGTH },
          uMouseActive: { value: 0 },
          uIntro: { value: 0 },
        },
      });
      return {
        useFBO: false as const,
        surfGeo,
        ambGeo,
        surfMat: fallbackMat,
        ambMat,
        rimMat,
        coreMat,
        dispose: () => {
          surfGeo.dispose();
          ambGeo.dispose();
          fallbackMat.dispose();
          ambMat.dispose();
          rimMat.dispose();
          coreMat.dispose();
        },
      };
    }

    // Permanent reference DataTextures for FBO simulation
    const restTex = new THREE.DataTexture(surfPos, texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    restTex.minFilter = THREE.NearestFilter;
    restTex.magFilter = THREE.NearestFilter;
    restTex.needsUpdate = true;

    const attrTex = new THREE.DataTexture(surfAttr, texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    attrTex.minFilter = THREE.NearestFilter;
    attrTex.magFilter = THREE.NearestFilter;
    attrTex.needsUpdate = true;

    const normTex = new THREE.DataTexture(surfNorm, texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    normTex.minFilter = THREE.NearestFilter;
    normTex.magFilter = THREE.NearestFilter;
    normTex.needsUpdate = true;

    // Ping-pong render targets for BOUNDED DISPLACEMENT & VELOCITY — initialized at EXACT ZERO!
    const dispRT = [createSimTarget(texSize, rtType), createSimTarget(texSize, rtType)];
    const velRT = [createSimTarget(texSize, rtType), createSimTarget(texSize, rtType)];

    const zeroData = new Float32Array(surfTotal * 4);
    const zeroTex = new THREE.DataTexture(zeroData, texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    zeroTex.minFilter = THREE.NearestFilter;
    zeroTex.magFilter = THREE.NearestFilter;
    zeroTex.needsUpdate = true;

    const simScene = new THREE.Scene();
    const simCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);
    const copyMat = new THREE.ShaderMaterial({
      vertexShader: SIM_VERT,
      fragmentShader: `
        precision highp float;
        uniform sampler2D uSrc;
        varying vec2 vUv;
        void main() { gl_FragColor = texture2D(uSrc, vUv); }
      `,
      uniforms: { uSrc: { value: zeroTex } },
    });
    const quadMesh = new THREE.Mesh(quadGeo, copyMat);
    simScene.add(quadMesh);

    const prevTarget = gl.getRenderTarget();
    gl.setRenderTarget(dispRT[0]);
    gl.render(simScene, simCam);
    gl.setRenderTarget(dispRT[1]);
    gl.render(simScene, simCam);
    gl.setRenderTarget(velRT[0]);
    gl.render(simScene, simCam);
    gl.setRenderTarget(velRT[1]);
    gl.render(simScene, simCam);
    gl.setRenderTarget(prevTarget);

    const velSimMat = new THREE.ShaderMaterial({
      vertexShader: SIM_VERT,
      fragmentShader: VEL_SIM_FRAG,
      uniforms: {
        uDispTex: { value: dispRT[0].texture },
        uVelTex: { value: velRT[0].texture },
        uRestTex: { value: restTex },
        uAttrTex: { value: attrTex },
        uNormTex: { value: normTex },
        uTime: { value: 0 },
        uDt: { value: 0.016 },
        uMouse: { value: new THREE.Vector3(0, 0, 0) },
        uMouseVelocity: { value: new THREE.Vector3(0, 0, 0) },
        uInteractionRadius: { value: INTERACTION_RADIUS },
        uInteractionStrength: { value: INTERACTION_STRENGTH },
        uReturnStrength: { value: RETURN_STRENGTH },
        uMouseActive: { value: 0 },
        uRipplePos: { value: new THREE.Vector3(0, 0, 0) },
        uRipplePower: { value: 0 },
      },
    });

    const dispSimMat = new THREE.ShaderMaterial({
      vertexShader: SIM_VERT,
      fragmentShader: DISP_SIM_FRAG,
      uniforms: {
        uDispTex: { value: dispRT[0].texture },
        uVelTex: { value: velRT[1].texture },
        uRestTex: { value: restTex },
        uAttrTex: { value: attrTex },
        uNormTex: { value: normTex },
        uTime: { value: 0 },
        uDt: { value: 0.016 },
        uMouse: { value: new THREE.Vector3(0, 0, 0) },
        uInteractionRadius: { value: INTERACTION_RADIUS },
        uMouseActive: { value: 0 },
        uRipplePos: { value: new THREE.Vector3(0, 0, 0) },
        uRipplePower: { value: 0 },
      },
    });

    const surfMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_RENDER_VERT,
      fragmentShader: PARTICLE_RENDER_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      uniforms: {
        uDispTex: { value: dispRT[0].texture },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uBaseSize: { value: 3.4 },
        uTime: { value: 0 },
        uIntro: { value: 0 },
        uLightDir: { value: new THREE.Vector2(0, 0) },
        uMouse: { value: new THREE.Vector3(0, 0, 0) },
        uMouseVelocity: { value: new THREE.Vector3(0, 0, 0) },
        uInteractionRadius: { value: INTERACTION_RADIUS },
        uInteractionStrength: { value: INTERACTION_STRENGTH },
        uReturnStrength: { value: RETURN_STRENGTH },
        uMouseActive: { value: 0 },
      },
    });

    return {
      useFBO: true as const,
      surfGeo,
      ambGeo,
      surfMat,
      ambMat,
      rimMat,
      coreMat,
      simScene,
      simCam,
      quadMesh,
      velSimMat,
      dispSimMat,
      dispRT,
      velRT,
      ping: 0,
      dispose: () => {
        surfGeo.dispose();
        ambGeo.dispose();
        surfMat.dispose();
        ambMat.dispose();
        rimMat.dispose();
        coreMat.dispose();
        quadGeo.dispose();
        copyMat.dispose();
        velSimMat.dispose();
        dispSimMat.dispose();
        restTex.dispose();
        attrTex.dispose();
        normTex.dispose();
        zeroTex.dispose();
        dispRT[0].dispose();
        dispRT[1].dispose();
        velRT[0].dispose();
        velRT[1].dispose();
      },
    };
  }, [cloud, textures, gl]);

  useEffect(() => {
    return () => {
      gpu?.dispose();
    };
  }, [gpu]);

  useFrame((state, rawDelta) => {
    if (!gpu || !groupRef.current) return;

    const dt = Math.min(rawDelta, 0.028);
    timeRef.current += dt;
    const t = timeRef.current;
    const p = pointerRef.current;

    // Gentle 3D sculptural tilt parallax (keeps silhouette centered and readable)
    groupRef.current.rotation.y = THREE.MathUtils.lerp(groupRef.current.rotation.y, p.nx * 0.048, dt * 4.0);
    groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, -p.ny * 0.028, dt * 4.0);
    groupRef.current.updateMatrixWorld();

    // Zero-allocation raycast onto portrait local z=0 plane
    planeNormal.set(0, 0, 1).applyQuaternion(groupRef.current.quaternion);
    hitPlane.setFromNormalAndCoplanarPoint(planeNormal, groupRef.current.position);
    ndcVec.set(p.nx, p.ny);
    raycaster.setFromCamera(ndcVec, state.camera);

    if (raycaster.ray.intersectPlane(hitPlane, hitPoint)) {
      invMat.copy(groupRef.current.matrixWorld).invert();
      hitPoint.applyMatrix4(invMat);
      prevMouseRef.current.copy(smoothMouseRef.current);
      smoothMouseRef.current.lerp(hitPoint, Math.min(1, dt * 14));
      mouseVelRef.current
        .subVectors(smoothMouseRef.current, prevMouseRef.current)
        .divideScalar(Math.max(dt, 0.008))
        .clampLength(0, 1.8);
    }

    mouseActiveRef.current = THREE.MathUtils.lerp(
      mouseActiveRef.current,
      p.active,
      dt * (p.active > mouseActiveRef.current ? 12.0 : 3.2)
    );

    // Gentle localized click ripple (NEVER triggers full-body explosion)
    if (p.clicked !== lastClickRef.current && p.clicked > 0) {
      lastClickRef.current = p.clicked;
      ndcVec.set(p.clickNx, p.clickNy);
      raycaster.setFromCamera(ndcVec, state.camera);
      if (raycaster.ray.intersectPlane(hitPlane, hitPoint)) {
        invMat.copy(groupRef.current.matrixWorld).invert();
        hitPoint.applyMatrix4(invMat);
        ripplePosRef.current.copy(hitPoint);
        ripplePowerRef.current = 1.0;
      }
    }
    ripplePowerRef.current = Math.max(0, ripplePowerRef.current - dt * 1.9);

    const mouseUvX = THREE.MathUtils.clamp(smoothMouseRef.current.x / PORTRAIT_ASPECT + 0.5, 0, 1);
    const mouseUvY = THREE.MathUtils.clamp(smoothMouseRef.current.y + 0.5, 0, 1);
    const dpr = Math.min(gl.getPixelRatio(), 2);
    const intro = introRef.current;

    // Update rim halo & solid graphite undercoat
    gpu.rimMat.uniforms.uTime.value = t;
    gpu.rimMat.uniforms.uIntro.value = intro;
    gpu.rimMat.uniforms.uMouseUv.value.set(mouseUvX, mouseUvY);
    gpu.rimMat.uniforms.uMouseActive.value = mouseActiveRef.current;
    gpu.coreMat.uniforms.uIntro.value = intro;

    // Update SYSTEM B: Ambient outer silhouette particles
    gpu.ambMat.uniforms.uTime.value = t;
    gpu.ambMat.uniforms.uPixelRatio.value = dpr;
    gpu.ambMat.uniforms.uBaseSize.value = framing.baseSize;
    gpu.ambMat.uniforms.uIntro.value = intro;
    gpu.ambMat.uniforms.uMouse.value.copy(smoothMouseRef.current);
    gpu.ambMat.uniforms.uInteractionRadius.value = INTERACTION_RADIUS;
    gpu.ambMat.uniforms.uMouseActive.value = mouseActiveRef.current;

    if (!gpu.useFBO) {
      gpu.surfMat.uniforms.uTime.value = t;
      gpu.surfMat.uniforms.uPixelRatio.value = dpr;
      gpu.surfMat.uniforms.uBaseSize.value = framing.baseSize;
      gpu.surfMat.uniforms.uMouse.value.copy(smoothMouseRef.current);
      gpu.surfMat.uniforms.uMouseVelocity.value.copy(mouseVelRef.current);
      gpu.surfMat.uniforms.uInteractionRadius.value = INTERACTION_RADIUS;
      gpu.surfMat.uniforms.uInteractionStrength.value = INTERACTION_STRENGTH;
      gpu.surfMat.uniforms.uReturnStrength.value = RETURN_STRENGTH;
      gpu.surfMat.uniforms.uMouseActive.value = mouseActiveRef.current;
      gpu.surfMat.uniforms.uIntro.value = intro;
      return;
    }

    // Ping-pong bounded displacement simulation for SYSTEM A
    const readIdx = gpu.ping;
    const writeIdx = 1 - readIdx;

    gpu.quadMesh.material = gpu.velSimMat;
    gpu.velSimMat.uniforms.uDispTex.value = gpu.dispRT[readIdx].texture;
    gpu.velSimMat.uniforms.uVelTex.value = gpu.velRT[readIdx].texture;
    gpu.velSimMat.uniforms.uTime.value = t;
    gpu.velSimMat.uniforms.uDt.value = dt;
    gpu.velSimMat.uniforms.uMouse.value.copy(smoothMouseRef.current);
    gpu.velSimMat.uniforms.uMouseVelocity.value.copy(mouseVelRef.current);
    gpu.velSimMat.uniforms.uInteractionRadius.value = INTERACTION_RADIUS;
    gpu.velSimMat.uniforms.uInteractionStrength.value = INTERACTION_STRENGTH;
    gpu.velSimMat.uniforms.uReturnStrength.value = RETURN_STRENGTH;
    gpu.velSimMat.uniforms.uMouseActive.value = mouseActiveRef.current;
    gpu.velSimMat.uniforms.uRipplePos.value.copy(ripplePosRef.current);
    gpu.velSimMat.uniforms.uRipplePower.value = ripplePowerRef.current;

    gl.setRenderTarget(gpu.velRT[writeIdx]);
    gl.render(gpu.simScene, gpu.simCam);

    gpu.quadMesh.material = gpu.dispSimMat;
    gpu.dispSimMat.uniforms.uDispTex.value = gpu.dispRT[readIdx].texture;
    gpu.dispSimMat.uniforms.uVelTex.value = gpu.velRT[writeIdx].texture;
    gpu.dispSimMat.uniforms.uTime.value = t;
    gpu.dispSimMat.uniforms.uDt.value = dt;
    gpu.dispSimMat.uniforms.uMouse.value.copy(smoothMouseRef.current);
    gpu.dispSimMat.uniforms.uInteractionRadius.value = INTERACTION_RADIUS;
    gpu.dispSimMat.uniforms.uMouseActive.value = mouseActiveRef.current;
    gpu.dispSimMat.uniforms.uRipplePos.value.copy(ripplePosRef.current);
    gpu.dispSimMat.uniforms.uRipplePower.value = ripplePowerRef.current;

    gl.setRenderTarget(gpu.dispRT[writeIdx]);
    gl.render(gpu.simScene, gpu.simCam);
    gl.setRenderTarget(null);

    gpu.ping = writeIdx;

    gpu.surfMat.uniforms.uDispTex.value = gpu.dispRT[writeIdx].texture;
    gpu.surfMat.uniforms.uPixelRatio.value = dpr;
    gpu.surfMat.uniforms.uBaseSize.value = framing.baseSize;
    gpu.surfMat.uniforms.uTime.value = t;
    gpu.surfMat.uniforms.uIntro.value = intro;
    gpu.surfMat.uniforms.uLightDir.value.set(p.nx, p.ny);
    gpu.surfMat.uniforms.uMouse.value.copy(smoothMouseRef.current);
    gpu.surfMat.uniforms.uMouseVelocity.value.copy(mouseVelRef.current);
    gpu.surfMat.uniforms.uInteractionRadius.value = INTERACTION_RADIUS;
    gpu.surfMat.uniforms.uInteractionStrength.value = INTERACTION_STRENGTH;
    gpu.surfMat.uniforms.uReturnStrength.value = RETURN_STRENGTH;
    gpu.surfMat.uniforms.uMouseActive.value = mouseActiveRef.current;
  });

  if (!gpu) return null;

  return (
    <group
      ref={groupRef}
      position={[0, framing.posY, 0]}
      scale={[framing.scale, framing.scale, framing.scale]}
    >
      {/* Layer 1: Tight outer silhouette silver-white rim halo (exact 1:1 alignment) */}
      <mesh position={[0, 0, -0.05]} renderOrder={0} material={gpu.rimMat}>
        <planeGeometry args={[PORTRAIT_ASPECT, 1.0]} />
      </mesh>

      {/* Layer 2: Permanent solid dark graphite sculpted base (never disappears) */}
      <mesh renderOrder={1} material={gpu.coreMat}>
        <planeGeometry args={[PORTRAIT_ASPECT, 1.0, 96, 96]} />
      </mesh>

      {/* SYSTEM A: 63,036 anchored metallic silver surface particles (96.2%) */}
      <points geometry={gpu.surfGeo} material={gpu.surfMat} renderOrder={2} />

      {/* SYSTEM B: 2,500 restrained narrow-band silhouette ambient particles (3.8%) */}
      <points geometry={gpu.ambGeo} material={gpu.ambMat} renderOrder={3} />
    </group>
  );
}
