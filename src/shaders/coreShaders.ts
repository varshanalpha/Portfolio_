// Supporting shader layers:
// 1. Back Silhouette Rim Halo — soft seamless silver glow hugging hair/neck/shoulders (zero dark dip)
// 2. Eroded Interior Graphite Core — retracted strictly INSIDE the silver particles via 4-tap alpha
//    erosion so ZERO dark/black outline can ever appear around the portrait silhouette!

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

    // Smooth seamless outer aura strictly outside opaque interior — zero dark ring, zero hard stroke
    float outerMask = 1.0 - smoothstep(0.65, 0.99, alphaCore);
    float outerAura = pow(halo, 1.18) * outerMask;

    float breathe = 0.93 + 0.07 * sin(uTime * 1.1);
    float mDist = length(vUv - uMouseUv);
    float mBoost = smoothstep(0.26, 0.0, mDist) * uMouseActive * 0.24;

    float waveT = fract(uTime / 5.4);
    float wavePos = mix(-0.3, 1.3, waveT);
    float waveCoord = vUv.x * 0.68 + vUv.y * 0.32;
    float waveBoost = exp(-pow((waveCoord - wavePos) / 0.15, 2.0)) * sin(waveT * 3.14159265) * 0.14;

    float intensity = outerAura * (0.76 * breathe + mBoost + waveBoost) * smoothstep(0.0, 0.7, uIntro);
    if (intensity < 0.005) discard;

    vec3 col = mix(vec3(0.76, 0.83, 0.95), vec3(0.95, 0.975, 1.0), clamp(outerAura * 1.1, 0.0, 1.0));
    gl_FragColor = vec4(col, clamp(intensity, 0.0, 0.78));
  }
`;

export const OCCLUSION_CORE_VERT = /* glsl */ `
  uniform sampler2D uDepthTex;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    float d = texture2D(uDepthTex, uv).r;
    vec3 p = position;
    p.z += (d - 0.35) * 0.24 - 0.015;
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

    // 8-direction morphological alpha erosion (~4px inward at 912x799):
    // GUARANTEES the dark graphite undercoat NEVER sticks out past the silver outer particles!
    vec2 px = vec2(4.0 / 912.0, 4.0 / 799.0);
    float minA = tex.a;
    minA = min(minA, texture2D(uPortraitTex, vUv + vec2( px.x,  0.0)).a);
    minA = min(minA, texture2D(uPortraitTex, vUv + vec2(-px.x,  0.0)).a);
    minA = min(minA, texture2D(uPortraitTex, vUv + vec2( 0.0,  px.y)).a);
    minA = min(minA, texture2D(uPortraitTex, vUv + vec2( 0.0, -px.y)).a);
    minA = min(minA, texture2D(uPortraitTex, vUv + vec2( px.x,  px.y) * 0.707).a);
    minA = min(minA, texture2D(uPortraitTex, vUv + vec2(-px.x,  px.y) * 0.707).a);
    minA = min(minA, texture2D(uPortraitTex, vUv + vec2( px.x, -px.y) * 0.707).a);
    minA = min(minA, texture2D(uPortraitTex, vUv + vec2(-px.x, -px.y) * 0.707).a);

    float coreMask = smoothstep(0.72, 0.96, minA);
    if (coreMask < 0.02) discard;

    // Subtle interior silver-charcoal backing strictly inside the portrait silhouette
    float lum = dot(tex.rgb, vec3(0.299, 0.587, 0.114));
    vec3 undercoat = vec3(lum * 0.34 + 0.025) * vec3(0.95, 0.97, 1.03);
    float vis = coreMask * mix(0.85, 1.0, smoothstep(0.0, 1.0, uIntro));

    gl_FragColor = vec4(undercoat, vis * 0.90);
  }
`;

// Zero-FBO vertex-shader simulation fallback using IDENTICAL uniform contract
export const FALLBACK_PARTICLE_VERT = /* glsl */ `
  precision highp float;

  attribute vec4 aRestPos;
  attribute vec4 aAttr;
  attribute vec4 aNorm;

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uBaseSize;
  uniform vec3 uMouse;
  uniform vec3 uMouseVelocity;
  uniform float uInteractionRadius;
  uniform float uInteractionStrength;
  uniform float uReturnStrength;
  uniform float uMouseActive;
  uniform float uIntro;

  varying float vLum;
  varying float vEnergy;
  varying float vRim;
  varying float vSpec;
  varying float vFaceStab;
  varying float vAlpha;
  varying float vActive;

  float softCap(float x, float maxVal) {
    float e2 = exp(clamp(2.0 * x / max(maxVal, 1e-4), -16.0, 16.0));
    return maxVal * ((e2 - 1.0) / (e2 + 1.0));
  }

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

    float t = uTime * 0.8 + seed * 12.0;
    float amp = mix(0.0032, 0.001, faceStab) + rim * 0.003;
    vec3 disp = vec3(sin(t), cos(t * 0.85), sin(t * 0.6)) * amp;

    float energy = 0.0;
    vec3 dVec = rest - uMouse;
    float dist = length(dVec.xy);
    float inf = smoothstep(uInteractionRadius, 0.0, dist) * uMouseActive;
    if (inf > 0.005) {
      float zoneScale = mix(1.0, 0.52, faceStab) * (1.0 + rim * 0.4);
      vec3 dir = normalize(vec3(dVec.xy, 0.25) + vec3(1e-4));
      vec3 swirl = normalize(vec3(-dVec.y, dVec.x, 0.15) + vec3(1e-4));
      float speed = min(length(uMouseVelocity.xy), 2.2);
      vec3 push = (dir * 0.55 + swirl * 0.28) * (0.042 + speed * 0.036) * uInteractionStrength
                + uMouseVelocity * 0.022 * uInteractionStrength;
      disp += push * inf * zoneScale;
      energy = clamp(inf * (0.65 + speed * 0.25), 0.0, 1.0);
    }

    float maxDisp = mix(0.092, 0.044, faceStab) + rim * 0.026;
    float dLen = length(disp);
    if (dLen > 1e-5) {
      disp *= softCap(dLen, maxDisp) / dLen;
    }

    vec3 pos = rest + disp;
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float ptSize = uBaseSize * aAttr.y * (1.0 + energy * 0.22);
    gl_PointSize = clamp(ptSize * uPixelRatio * (1.75 / max(-mvPos.z, 0.3)), 1.0, 10.5 * uPixelRatio);

    vLum = aAttr.x;
    vEnergy = energy;
    vRim = rim;
    vSpec = 0.12;
    vFaceStab = faceStab;
    vAlpha = clamp(0.96 * mix(0.86, 1.0, smoothstep(0.0, 1.0, uIntro)), 0.0, 1.0);

    gl_Position = projectionMatrix * mvPos;
  }
`;
