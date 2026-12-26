// Supporting shader layers keeping the portrait structurally solid and luminous at all times:
// 1. Back Silhouette Rim Halo — tight silver-white outer aura hugging hair, neck, and shoulders
// 2. Solid Dark Graphite Sculptural Core — never disappears or punches holes in the face!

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

  varying vec2 vUv;

  void main() {
    float halo = texture2D(uRimTex, vUv).r;
    float alphaCore = texture2D(uPortraitTex, vUv).a;

    // Strictly hug outer silhouette boundary — zero bleed inside dark t-shirt or face
    float outerAura = halo * (1.0 - alphaCore * 0.97);

    // Subtle calm breathing + delicate edge shimmer
    float breathe = 0.94 + 0.06 * sin(uTime * 1.05);
    float mDist = length(vUv - uMouseUv);
    float mBoost = smoothstep(0.22, 0.0, mDist) * uMouseActive * 0.16;

    float waveT = fract(uTime / 5.4);
    float wavePos = mix(-0.3, 1.3, waveT);
    float waveCoord = vUv.x * 0.68 + vUv.y * 0.32;
    float waveBoost = exp(-pow((waveCoord - wavePos) / 0.15, 2.0)) * sin(waveT * 3.14159265) * 0.14;

    float intensity = outerAura * (0.86 * breathe + mBoost + waveBoost);
    intensity *= smoothstep(0.0, 0.75, uIntro);

    vec3 col = mix(vec3(0.76, 0.83, 0.94), vec3(0.95, 0.975, 1.0), clamp(outerAura * 1.15, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(intensity, 0.0, 0.88));
  }
`;

export const OCCLUSION_CORE_VERT = /* glsl */ `
  uniform sampler2D uDepthTex;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    float d = texture2D(uDepthTex, uv).r;
    vec3 p = position;
    p.z += (d - 0.35) * 0.24 - 0.012; // sits cleanly right behind System A surface particles
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

export const OCCLUSION_CORE_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uPortraitTex;
  uniform float uIntro;

  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uPortraitTex, vUv);
    if (tex.a < 0.12) discard;

    // Permanent solid dark monochrome metallic base — NEVER disappears or punches holes!
    // Preserves crisp head/hair/face/shoulders silhouette and blocks heading bleed between micro-beads.
    float lum = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    vec3 undercoat = vec3(lum * 0.28 + 0.018) * vec3(0.95, 0.97, 1.03);
    float vis = tex.a * mix(0.85, 1.0, smoothstep(0.0, 1.0, uIntro));

    gl_FragColor = vec4(undercoat, vis * 0.96);
  }
`;

// Zero-FBO fallback vertex shader for System A (identical bounded reference-position model!)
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
  varying float vRim;
  varying float vSpec;
  varying float vFaceStab;
  varying float vAlpha;
  varying float vActive;

  void main() {
    vActive = aRestPos.w;
    if (vActive < 0.5) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      gl_PointSize = 0.0;
      return;
    }

    vec3 rest = aRestPos.xyz;
    float seed = aAttr.w;
    float rim = aAttr.z;
    float faceStab = aNorm.w;

    float t = uTime * 0.7 + seed * 12.0;
    float amp = mix(0.0024, 0.0008, faceStab) + rim * 0.002;
    vec3 disp = vec3(sin(t), cos(t * 0.85), sin(t * 0.6)) * amp;

    // Strictly bounded localized cursor ripple
    float energy = 0.0;
    vec3 dVec = rest - uMousePos;
    float dist = length(dVec.xy);
    float inf = smoothstep(0.145, 0.0, dist) * uMouseActive;
    if (inf > 0.01) {
      float cap = mix(0.024, 0.012, faceStab) + rim * 0.008;
      disp += normalize(vec3(dVec.xy, 0.3) + vec3(1e-4)) * inf * cap;
      energy = inf * 0.55;
    }

    vec3 pos = rest + disp;
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float ptSize = uBaseSize * aAttr.y * (1.0 + energy * 0.14);
    gl_PointSize = clamp(ptSize * uPixelRatio * (1.75 / max(-mvPos.z, 0.3)), 1.0, 9.5 * uPixelRatio);

    vLum = aAttr.x;
    vEnergy = energy;
    vRim = rim;
    vSpec = 0.10;
    vFaceStab = faceStab;
    vAlpha = clamp(0.95 * mix(0.84, 1.0, smoothstep(0.0, 1.0, uIntro)), 0.0, 1.0);

    gl_Position = projectionMatrix * mvPos;
  }
`;
