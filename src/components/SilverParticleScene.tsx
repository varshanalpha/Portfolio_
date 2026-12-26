import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import gsap from 'gsap';
import { POS_SIM_FRAG, SIM_VERT, VEL_SIM_FRAG } from '../shaders/particleSim';
import { PARTICLE_RENDER_FRAG, PARTICLE_RENDER_VERT } from '../shaders/particleRender';
import {
  FALLBACK_PARTICLE_VERT,
  LAYER_VERT,
  OCCLUSION_CORE_FRAG,
  OCCLUSION_CORE_VERT,
  RIM_HALO_FRAG,
} from '../shaders/coreShaders';

interface ParticleCloudData {
  count: number;
  texSize: number;
  pos: Float32Array;
  attr: Float32Array;
  norm: Float32Array;
}

interface SilverParticleSceneProps {
  pointerRef: React.MutableRefObject<{
    nx: number; // -1..1
    ny: number; // -1..1
    active: number; // 0..1
    clicked: number; // timestamp trigger
    clickNx: number;
    clickNy: number;
  }>;
  scrollScatterRef: React.MutableRefObject<number>;
  onReady?: () => void;
}

const PORTRAIT_ASPECT = 912 / 799; // exact cropped ratio (~1.14143)
const MAGIC_HEADER = 0x56415253; // "VARS"

function detectBestRTType(gl: THREE.WebGLRenderer): THREE.TextureDataType | null {
  const isWebGL2 = gl.capabilities.isWebGL2;
  const ctx = gl.getContext();

  if (isWebGL2) {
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
  scrollScatterRef,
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
  const burstPosRef = useRef(new THREE.Vector3(0, 0, 0));
  const burstUvRef = useRef(new THREE.Vector2(0.5, 0.5));
  const burstPowerRef = useRef(0);
  const lastClickRef = useRef(0);
  const timeRef = useRef(0);
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const hitPlane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), []);
  const hitPoint = useMemo(() => new THREE.Vector3(), []);
  const ndcVec = useMemo(() => new THREE.Vector2(), []);
  const invMat = useMemo(() => new THREE.Matrix4(), []);

  // Load particle binary & textures once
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
        const header = new Uint32Array(buf, 0, 4);
        if (header[0] !== MAGIC_HEADER) {
          throw new Error('Invalid particles.bin header');
        }
        const count = header[1];
        const texSize = header[2];
        const floatStart = 16;
        const posLen = count * 4;
        const pos = new Float32Array(buf, floatStart, posLen);
        const attr = new Float32Array(buf, floatStart + posLen * 4, posLen);
        const norm = new Float32Array(buf, floatStart + posLen * 8, posLen);

        portraitTex.colorSpace = THREE.NoColorSpace;
        portraitTex.minFilter = THREE.LinearFilter;
        portraitTex.magFilter = THREE.LinearFilter;
        depthTex.colorSpace = THREE.NoColorSpace;
        rimTex.colorSpace = THREE.NoColorSpace;

        setCloud({ count, texSize, pos, attr, norm });
        setTextures({ portrait: portraitTex, depth: depthTex, rim: rimTex });
      })
      .catch((err) => {
        console.error('Failed loading particle assets:', err);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Dispose loaded textures on unmount
  useEffect(() => {
    return () => {
      textures?.portrait.dispose();
      textures?.depth.dispose();
      textures?.rim.dispose();
    };
  }, [textures]);

  // Trigger silky GSAP intro materialize animation once ready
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
      duration: 1.65,
      ease: 'power3.out',
      onUpdate: () => {
        introRef.current = proxy.v;
      },
    });
    return () => {
      tween.kill();
    };
  }, [cloud, textures, onReady]);

  // Compute responsive world transform matching hero screenshot exactly
  const framing = useMemo(() => {
    const persp = camera as THREE.PerspectiveCamera;
    const fovRad = THREE.MathUtils.degToRad(persp.fov || 38);
    const camZ = persp.position.z || 2.2;
    const visibleH = 2 * Math.tan(fovRad / 2) * camZ;
    const aspect = size.width / Math.max(1, size.height);
    const visibleW = visibleH * aspect;

    // In reference screenshot, portrait height is ~86% of viewport height, flush to bottom
    let portraitH = visibleH * 0.86;
    const maxPortraitW = visibleW * 1.06;
    if (portraitH * PORTRAIT_ASPECT > maxPortraitW) {
      portraitH = maxPortraitW / PORTRAIT_ASPECT;
    }

    const posY = -visibleH * 0.5 + portraitH * 0.5;
    // Scale point sprites relative to actual pixel height so grain stays identical across resolutions
    const pxHeight = (portraitH / visibleH) * size.height;
    const baseSize = THREE.MathUtils.clamp((pxHeight / 780) * 4.25, 2.35, 5.4);

    return {
      scale: portraitH,
      posY,
      baseSize,
    };
  }, [camera, size.width, size.height]);

  // Build GPU FBO Ping-Pong Simulation + Render Geometry & Materials
  const gpu = useMemo(() => {
    if (!cloud || !textures) return null;

    const { count, texSize, pos, attr, norm } = cloud;
    const rtType = detectBestRTType(gl);
    const useFBO = rtType !== null;

    // Create BufferGeometry shared by FBO render or fallback render
    const geometry = new THREE.BufferGeometry();
    const dummyPos = new Float32Array(count * 3);
    const simUvs = new Float32Array(count * 2);

    for (let i = 0; i < count; i++) {
      dummyPos[i * 3] = pos[i * 4];
      dummyPos[i * 3 + 1] = pos[i * 4 + 1];
      dummyPos[i * 3 + 2] = pos[i * 4 + 2];

      const u = ((i % texSize) + 0.5) / texSize;
      const v = (Math.floor(i / texSize) + 0.5) / texSize;
      simUvs[i * 2] = u;
      simUvs[i * 2 + 1] = v;
    }

    geometry.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
    geometry.setAttribute('aSimUv', new THREE.BufferAttribute(simUvs, 2));
    geometry.setAttribute('aRestPos', new THREE.BufferAttribute(pos, 4));
    geometry.setAttribute('aAttr', new THREE.BufferAttribute(attr, 4));
    geometry.setAttribute('aNorm', new THREE.BufferAttribute(norm, 4));
    // Generous bounding sphere so particles never get frustum-culled during bursts
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 3.0);

    // Back Halo & Occlusion Core materials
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
        uScrollScatter: { value: 0 },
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
        uMouseUv: { value: new THREE.Vector2(0.5, 0.5) },
        uMouseActive: { value: 0 },
        uBurstPower: { value: 0 },
        uBurstUv: { value: new THREE.Vector2(0.5, 0.5) },
        uScrollScatter: { value: 0 },
      },
    });

    if (!useFBO) {
      const fallbackMat = new THREE.ShaderMaterial({
        vertexShader: FALLBACK_PARTICLE_VERT,
        fragmentShader: PARTICLE_RENDER_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        uniforms: {
          uTime: { value: 0 },
          uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
          uBaseSize: { value: 3.8 },
          uMousePos: { value: new THREE.Vector3(0, 0, 0) },
          uMouseActive: { value: 0 },
          uIntro: { value: 0 },
        },
      });
      return {
        useFBO: false as const,
        geometry,
        particleMat: fallbackMat,
        rimMat,
        coreMat,
        dispose: () => {
          geometry.dispose();
          fallbackMat.dispose();
          rimMat.dispose();
          coreMat.dispose();
        },
      };
    }

    // Build initial rest / attribute / normal DataTextures for FBO simulation
    const restTex = new THREE.DataTexture(pos, texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    restTex.minFilter = THREE.NearestFilter;
    restTex.magFilter = THREE.NearestFilter;
    restTex.needsUpdate = true;

    const attrTex = new THREE.DataTexture(attr, texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    attrTex.minFilter = THREE.NearestFilter;
    attrTex.magFilter = THREE.NearestFilter;
    attrTex.needsUpdate = true;

    const normTex = new THREE.DataTexture(norm, texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    normTex.minFilter = THREE.NearestFilter;
    normTex.magFilter = THREE.NearestFilter;
    normTex.needsUpdate = true;

    // Initial dispersed cloud positions for cinematic intro coalesce!
    const initPos = new Float32Array(count * 4);
    const initVel = new Float32Array(count * 4);
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    for (let i = 0; i < count; i++) {
      const seed = attr[i * 4 + 3];
      const angle = seed * Math.PI * 2.0 * 7.0;
      const spread = prefersReduced ? 0.0 : (0.14 + (seed * 0.34)) * (pos[i * 4 + 3] >= 1.5 ? 1.4 : 1.0);
      initPos[i * 4] = pos[i * 4] + Math.cos(angle) * spread;
      initPos[i * 4 + 1] = pos[i * 4 + 1] + Math.sin(angle * 1.3) * spread * 0.72;
      initPos[i * 4 + 2] = pos[i * 4 + 2] + Math.sin(angle * 0.7) * spread * 0.9;
      initPos[i * 4 + 3] = prefersReduced ? 0.0 : 0.45; // initial shimmer
      initVel[i * 4] = 0;
      initVel[i * 4 + 1] = 0;
      initVel[i * 4 + 2] = 0;
      initVel[i * 4 + 3] = seed;
    }

    const initPosTex = new THREE.DataTexture(initPos, texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    initPosTex.minFilter = THREE.NearestFilter;
    initPosTex.magFilter = THREE.NearestFilter;
    initPosTex.needsUpdate = true;

    const initVelTex = new THREE.DataTexture(initVel, texSize, texSize, THREE.RGBAFormat, THREE.FloatType);
    initVelTex.minFilter = THREE.NearestFilter;
    initVelTex.magFilter = THREE.NearestFilter;
    initVelTex.needsUpdate = true;

    // Create ping-pong render targets
    const posRT = [createSimTarget(texSize, rtType), createSimTarget(texSize, rtType)];
    const velRT = [createSimTarget(texSize, rtType), createSimTarget(texSize, rtType)];

    // Simulation fullscreen quad scene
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
      uniforms: { uSrc: { value: initPosTex } },
    });

    const quadMesh = new THREE.Mesh(quadGeo, copyMat);
    simScene.add(quadMesh);

    // Seed initial FBO contents
    const prevTarget = gl.getRenderTarget();
    copyMat.uniforms.uSrc.value = initPosTex;
    gl.setRenderTarget(posRT[0]);
    gl.render(simScene, simCam);
    gl.setRenderTarget(posRT[1]);
    gl.render(simScene, simCam);

    copyMat.uniforms.uSrc.value = initVelTex;
    gl.setRenderTarget(velRT[0]);
    gl.render(simScene, simCam);
    gl.setRenderTarget(velRT[1]);
    gl.render(simScene, simCam);
    gl.setRenderTarget(prevTarget);

    // Simulation materials
    const velSimMat = new THREE.ShaderMaterial({
      vertexShader: SIM_VERT,
      fragmentShader: VEL_SIM_FRAG,
      uniforms: {
        uPosTex: { value: posRT[0].texture },
        uVelTex: { value: velRT[0].texture },
        uRestTex: { value: restTex },
        uAttrTex: { value: attrTex },
        uNormTex: { value: normTex },
        uTime: { value: 0 },
        uDt: { value: 0.016 },
        uMousePos: { value: new THREE.Vector3(0, 0, 0) },
        uMouseVel: { value: new THREE.Vector3(0, 0, 0) },
        uMouseActive: { value: 0 },
        uBurstPos: { value: new THREE.Vector3(0, 0, 0) },
        uBurstPower: { value: 0 },
        uIntro: { value: prefersReduced ? 1 : 0 },
        uScrollScatter: { value: 0 },
      },
    });

    const posSimMat = new THREE.ShaderMaterial({
      vertexShader: SIM_VERT,
      fragmentShader: POS_SIM_FRAG,
      uniforms: {
        uPosTex: { value: posRT[0].texture },
        uVelTex: { value: velRT[1].texture },
        uRestTex: { value: restTex },
        uAttrTex: { value: attrTex },
        uNormTex: { value: normTex },
        uTime: { value: 0 },
        uDt: { value: 0.016 },
        uMousePos: { value: new THREE.Vector3(0, 0, 0) },
        uMouseVel: { value: new THREE.Vector3(0, 0, 0) },
        uMouseActive: { value: 0 },
        uBurstPos: { value: new THREE.Vector3(0, 0, 0) },
        uBurstPower: { value: 0 },
        uIntro: { value: prefersReduced ? 1 : 0 },
      },
    });

    // Main particle render shader material
    const particleMat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_RENDER_VERT,
      fragmentShader: PARTICLE_RENDER_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
      uniforms: {
        uPosTex: { value: posRT[0].texture },
        uVelTex: { value: velRT[0].texture },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uBaseSize: { value: 4.0 },
        uTime: { value: 0 },
        uIntro: { value: prefersReduced ? 1 : 0 },
        uLightDir: { value: new THREE.Vector2(0, 0) },
      },
    });

    return {
      useFBO: true as const,
      geometry,
      particleMat,
      rimMat,
      coreMat,
      simScene,
      simCam,
      quadMesh,
      velSimMat,
      posSimMat,
      posRT,
      velRT,
      ping: 0,
      dispose: () => {
        geometry.dispose();
        particleMat.dispose();
        rimMat.dispose();
        coreMat.dispose();
        quadGeo.dispose();
        copyMat.dispose();
        velSimMat.dispose();
        posSimMat.dispose();
        restTex.dispose();
        attrTex.dispose();
        normTex.dispose();
        initPosTex.dispose();
        initVelTex.dispose();
        posRT[0].dispose();
        posRT[1].dispose();
        velRT[0].dispose();
        velRT[1].dispose();
      },
    };
  }, [cloud, textures, gl]);

  // Cleanup all GPU resources on unmount
  useEffect(() => {
    return () => {
      gpu?.dispose();
    };
  }, [gpu]);

  // Per-frame simulation + subtle 3D parallax
  useFrame((state, rawDelta) => {
    if (!gpu || !groupRef.current) return;

    const dt = Math.min(rawDelta, 0.032);
    timeRef.current += dt;
    const t = timeRef.current;
    const p = pointerRef.current;

    // Smooth 3D sculptural tilt parallax toward cursor
    const targetRotY = p.nx * 0.075;
    const targetRotX = -p.ny * 0.042;
    groupRef.current.rotation.y = THREE.MathUtils.lerp(groupRef.current.rotation.y, targetRotY, dt * 4.5);
    groupRef.current.rotation.x = THREE.MathUtils.lerp(groupRef.current.rotation.x, targetRotX, dt * 4.5);
    groupRef.current.updateMatrixWorld();

    // Raycast pointer onto portrait's local z=0 plane
    ndcVec.set(p.nx, p.ny);
    raycaster.setFromCamera(ndcVec, state.camera);
    hitPlane.setFromNormalAndCoplanarPoint(
      new THREE.Vector3(0, 0, 1).applyQuaternion(groupRef.current.quaternion),
      groupRef.current.position
    );

    if (raycaster.ray.intersectPlane(hitPlane, hitPoint)) {
      invMat.copy(groupRef.current.matrixWorld).invert();
      hitPoint.applyMatrix4(invMat);
      prevMouseRef.current.copy(smoothMouseRef.current);
      smoothMouseRef.current.lerp(hitPoint, Math.min(1, dt * 16));
      mouseVelRef.current
        .subVectors(smoothMouseRef.current, prevMouseRef.current)
        .divideScalar(Math.max(dt, 0.008));
      mouseVelRef.current.clampLength(0, 3.2);
    }

    // Smooth hover activity decay
    mouseActiveRef.current = THREE.MathUtils.lerp(mouseActiveRef.current, p.active, dt * 6.5);

    // Handle click/tap shockwave trigger
    if (p.clicked !== lastClickRef.current && p.clicked > 0) {
      lastClickRef.current = p.clicked;
      ndcVec.set(p.clickNx, p.clickNy);
      raycaster.setFromCamera(ndcVec, state.camera);
      if (raycaster.ray.intersectPlane(hitPlane, hitPoint)) {
        invMat.copy(groupRef.current.matrixWorld).invert();
        hitPoint.applyMatrix4(invMat);
        burstPosRef.current.copy(hitPoint);
        burstUvRef.current.set(
          THREE.MathUtils.clamp(hitPoint.x / PORTRAIT_ASPECT + 0.5, 0, 1),
          THREE.MathUtils.clamp(hitPoint.y + 0.5, 0, 1)
        );
        burstPowerRef.current = 1.0;
      }
    }
    burstPowerRef.current = Math.max(0, burstPowerRef.current - dt * 2.15);

    // Convert local mouse position to portrait UV
    const mouseUvX = THREE.MathUtils.clamp(smoothMouseRef.current.x / PORTRAIT_ASPECT + 0.5, 0, 1);
    const mouseUvY = THREE.MathUtils.clamp(smoothMouseRef.current.y + 0.5, 0, 1);

    const intro = introRef.current;
    const scrollScatter = scrollScatterRef.current;

    // Update supporting layers
    gpu.rimMat.uniforms.uTime.value = t;
    gpu.rimMat.uniforms.uIntro.value = intro;
    gpu.rimMat.uniforms.uMouseUv.value.set(mouseUvX, mouseUvY);
    gpu.rimMat.uniforms.uMouseActive.value = mouseActiveRef.current;
    gpu.rimMat.uniforms.uScrollScatter.value = scrollScatter;

    gpu.coreMat.uniforms.uIntro.value = intro;
    gpu.coreMat.uniforms.uMouseUv.value.set(mouseUvX, mouseUvY);
    gpu.coreMat.uniforms.uMouseActive.value = mouseActiveRef.current;
    gpu.coreMat.uniforms.uBurstPower.value = burstPowerRef.current;
    gpu.coreMat.uniforms.uBurstUv.value.copy(burstUvRef.current);
    gpu.coreMat.uniforms.uScrollScatter.value = scrollScatter;

    const dpr = Math.min(gl.getPixelRatio(), 2);

    if (!gpu.useFBO) {
      gpu.particleMat.uniforms.uTime.value = t;
      gpu.particleMat.uniforms.uPixelRatio.value = dpr;
      gpu.particleMat.uniforms.uBaseSize.value = framing.baseSize;
      gpu.particleMat.uniforms.uMousePos.value.copy(smoothMouseRef.current);
      gpu.particleMat.uniforms.uMouseActive.value = mouseActiveRef.current;
      gpu.particleMat.uniforms.uIntro.value = intro;
      return;
    }

    // Ping-pong GPU simulation step
    const readIdx = gpu.ping;
    const writeIdx = 1 - readIdx;

    // Step 1: Velocity
    gpu.quadMesh.material = gpu.velSimMat;
    gpu.velSimMat.uniforms.uPosTex.value = gpu.posRT[readIdx].texture;
    gpu.velSimMat.uniforms.uVelTex.value = gpu.velRT[readIdx].texture;
    gpu.velSimMat.uniforms.uTime.value = t;
    gpu.velSimMat.uniforms.uDt.value = dt;
    gpu.velSimMat.uniforms.uMousePos.value.copy(smoothMouseRef.current);
    gpu.velSimMat.uniforms.uMouseVel.value.copy(mouseVelRef.current);
    gpu.velSimMat.uniforms.uMouseActive.value = mouseActiveRef.current;
    gpu.velSimMat.uniforms.uBurstPos.value.copy(burstPosRef.current);
    gpu.velSimMat.uniforms.uBurstPower.value = burstPowerRef.current;
    gpu.velSimMat.uniforms.uIntro.value = intro;
    gpu.velSimMat.uniforms.uScrollScatter.value = scrollScatter;

    gl.setRenderTarget(gpu.velRT[writeIdx]);
    gl.render(gpu.simScene, gpu.simCam);

    // Step 2: Position + Energy
    gpu.quadMesh.material = gpu.posSimMat;
    gpu.posSimMat.uniforms.uPosTex.value = gpu.posRT[readIdx].texture;
    gpu.posSimMat.uniforms.uVelTex.value = gpu.velRT[writeIdx].texture;
    gpu.posSimMat.uniforms.uTime.value = t;
    gpu.posSimMat.uniforms.uDt.value = dt;
    gpu.posSimMat.uniforms.uMousePos.value.copy(smoothMouseRef.current);
    gpu.posSimMat.uniforms.uMouseVel.value.copy(mouseVelRef.current);
    gpu.posSimMat.uniforms.uMouseActive.value = mouseActiveRef.current;
    gpu.posSimMat.uniforms.uBurstPos.value.copy(burstPosRef.current);
    gpu.posSimMat.uniforms.uBurstPower.value = burstPowerRef.current;
    gpu.posSimMat.uniforms.uIntro.value = intro;

    gl.setRenderTarget(gpu.posRT[writeIdx]);
    gl.render(gpu.simScene, gpu.simCam);
    gl.setRenderTarget(null);

    gpu.ping = writeIdx;

    // Bind updated simulation textures to particle render material
    gpu.particleMat.uniforms.uPosTex.value = gpu.posRT[writeIdx].texture;
    gpu.particleMat.uniforms.uVelTex.value = gpu.velRT[writeIdx].texture;
    gpu.particleMat.uniforms.uPixelRatio.value = dpr;
    gpu.particleMat.uniforms.uBaseSize.value = framing.baseSize;
    gpu.particleMat.uniforms.uTime.value = t;
    gpu.particleMat.uniforms.uIntro.value = intro;
    gpu.particleMat.uniforms.uLightDir.value.set(p.nx, p.ny);
  });

  if (!gpu) return null;

  return (
    <group
      ref={groupRef}
      position={[0, framing.posY, 0]}
      scale={[framing.scale, framing.scale, framing.scale]}
    >
      {/* Layer 1: Luminous silver-white silhouette rim halo behind portrait (exact 1:1 crop alignment) */}
      <mesh position={[0, 0, -0.05]} renderOrder={0} material={gpu.rimMat}>
        <planeGeometry args={[PORTRAIT_ASPECT, 1.0]} />
      </mesh>

      {/* Layer 2: Subtle dark monochrome sculptural undercoat (opens window on cursor/burst!) */}
      <mesh renderOrder={1} material={gpu.coreMat}>
        <planeGeometry args={[PORTRAIT_ASPECT, 1.0, 96, 96]} />
      </mesh>

      {/* Layer 3: 65,536 GPU Ping-Pong FBO Silver Dust Sculpture Particles */}
      <points geometry={gpu.geometry} material={gpu.particleMat} renderOrder={2} frustumCulled={false} />
    </group>
  );
}
