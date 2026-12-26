// Zero-FBO vertex-shader simulation fallback using identical uniform contract.
// All backing/silhouette/rim-plane meshes have been completely removed — ONLY silver particles render.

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
