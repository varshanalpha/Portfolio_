// Supporting shader layers that elevate the portrait to studio feature-film quality:
// 1. Back Silhouette Rim Halo — exact glowing silver-white aura hugging hair, neck, and shoulders
// 2. Dark Sculptural Occlusion Core — deep obsidian-silver displaced silhouette strictly behind particles
//    so VARSHAN text never leaks awkwardly through micro-gaps at rest, yet cleanly reveals VARSHAN
//    when cursor sweeps particles away!

export const LAYER_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const RIM_HALO_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uRimTex;
  uniform sampler2D uPortraitTex;
  uniform float uTime;
  uniform float uIntro;
  uniform vec2 uMouseUv;
  uniform float uMouseActive;
  uniform float uScrollScatter;

  varying vec2 vUv;

  void main() {
    float halo = texture2D(uRimTex, vUv).r;
    float alphaCore = texture2D(uPortraitTex, vUv).a;

    // Strictly hug the outer silhouette aura (hair, shoulders, lapels) with zero bleed inside dark t-shirt/face
    float outerAura = halo * (1.0 - alphaCore * 0.96);

    // Subtle breathing glow + cursor energy lift
    float breathe = 0.92 + 0.08 * sin(uTime * 1.15);
    float mDist = length(vUv - uMouseUv);
    float mBoost = exp(-pow(mDist / 0.24, 2.0)) * uMouseActive * 0.36;

    // Subtle traveling rim highlight matching autonomous energy wave
    float waveT = fract(uTime / 4.6);
    float wavePos = mix(-0.35, 1.35, waveT);
    float waveCoord = vUv.x * 0.68 + vUv.y * 0.32;
    float waveBoost = exp(-pow((waveCoord - wavePos) / 0.16, 2.0)) * sin(waveT * 3.14159265) * 0.28;

    float intensity = outerAura * (0.82 * breathe + mBoost + waveBoost);
    intensity *= smoothstep(0.15, 0.95, uIntro) * (1.0 - uScrollScatter * 0.75);

    // Cool luminous silver-white aura tint matching hero screenshot
    vec3 col = mix(vec3(0.76, 0.83, 0.95), vec3(0.97, 0.985, 1.0), clamp(outerAura * 1.2 + mBoost, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(intensity, 0.0, 0.95));
  }
`;

export const OCCLUSION_CORE_VERT = /* glsl */ `
  uniform sampler2D uDepthTex;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    float d = texture2D(uDepthTex, uv).r;
    vec3 p = position;
    p.z += (d - 0.35) * 0.28 - 0.014; // sit microscopically behind surface particles
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

export const OCCLUSION_CORE_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uPortraitTex;
  uniform float uIntro;
  uniform vec2 uMouseUv;
  uniform float uMouseActive;
  uniform float uBurstPower;
  uniform vec2 uBurstUv;
  uniform float uScrollScatter;

  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uPortraitTex, vUv);
    if (tex.a < 0.08) discard;

    // Punch a soft organic window when cursor/burst sweeps particles away
    // so the background "VARSHAN" typography peeks through dramatically!
    float mDist = length(vUv - uMouseUv);
    float mHole = exp(-pow(mDist / 0.145, 2.0)) * uMouseActive * 0.92;

    float bDist = length(vUv - uBurstUv);
    float bHole = exp(-pow(bDist / 0.22, 2.0)) * uBurstPower * 0.95;

    float visibility = tex.a * smoothstep(0.25, 0.98, uIntro) * (1.0 - max(mHole, bHole)) * (1.0 - uScrollScatter * 0.9);
    if (visibility < 0.02) discard;

    // Strictly dark charcoal-graphite monochrome undercoat — zero exposed skin,
    // preserves deep shadows & crisp contrast underneath the 65,536 metallic silver particles
    float lum = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    vec3 undercoat = vec3(lum * 0.24 + 0.015) * vec3(0.95, 0.97, 1.04);

    gl_FragColor = vec4(undercoat, visibility * 0.92);
  }
`;

// Zero-FBO vertex shader fallback (for rare devices lacking float/half-float render targets)
export const FALLBACK_PARTICLE_VERT = /* glsl */ `
  precision highp float;

  attribute vec4 aRestPos;
  attribute vec4 aAttr;
  attribute vec4 aNorm;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uBaseSize;
  uniform vec3 uMousePos;
  uniform float uMouseActive;
  uniform float uIntro;

  varying float vLum;
  varying float vEnergy;
  varying float vLayer;
  varying float vRim;
  varying float vSeed;
  varying float vSpec;
  varying float vFaceMask;
  varying float vAlpha;
  varying float vTwinkle;

  void main() {
    vec3 pos = aRestPos.xyz;
    float layer = aRestPos.w;
    float lum = aAttr.x;
    float sizeBase = aAttr.y;
    float rim = aAttr.z;
    float seed = aAttr.w;

    float t = uTime * 0.8 + seed * 12.0;
    vec3 drift = vec3(sin(t), cos(t * 0.82), sin(t * 0.6)) * (layer >= 1.5 ? 0.032 : layer > 0.5 ? 0.012 : 0.002);
    pos += drift;

    // Simple smooth mouse repulsion + energy flare
    float energy = 0.0;
    vec3 dVec = pos - uMousePos;
    float dist = length(dVec.xy);
    float inf = exp(-pow(dist / 0.20, 2.0)) * uMouseActive;
    if (inf > 0.01) {
      vec3 push = normalize(vec3(dVec.xy, 0.35) + vec3(1e-4));
      pos += push * inf * (0.12 + 0.14 * seed);
      energy = clamp(inf * 1.1, 0.0, 1.0);
    }

    // Autonomous wave shimmer
    float waveT = fract(uTime / 4.6);
    float wavePos = mix(-0.92, 0.92, waveT);
    float wb = exp(-pow((aRestPos.x * 0.78 + aRestPos.y * 0.62 - wavePos) / 0.13, 2.0)) * sin(waveT * 3.14159265);
    pos += vec3(sin(t * 1.5), cos(t * 1.2), 0.5) * wb * (layer > 0.5 ? 0.025 : 0.008);
    energy = max(energy, wb * 0.55 * (0.35 + rim));

    // Intro cloud coalesce
    float invIntro = 1.0 - smoothstep(0.0, 1.0, uIntro);
    pos += vec3(cos(seed * 25.0), sin(seed * 31.0), sin(seed * 17.0)) * invIntro * 0.35;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float twinkle = 0.75 + 0.25 * sin(uTime * 2.2 + seed * 40.0);
    gl_PointSize = clamp(uBaseSize * sizeBase * (1.0 + energy * 0.9) * uPixelRatio * (1.75 / max(-mvPos.z, 0.25)), 1.0, 24.0 * uPixelRatio);

    vLum = lum;
    vEnergy = energy;
    vLayer = layer;
    vRim = rim;
    vSeed = seed;
    vSpec = 0.12;
    vFaceMask = aNorm.w;
    vAlpha = clamp((layer >= 0.5 ? 0.72 * twinkle : 0.95) * smoothstep(0.0, 0.65, uIntro + seed * 0.2), 0.0, 1.0);
    vTwinkle = twinkle;

    gl_Position = projectionMatrix * mvPos;
  }
`;
