// =========================================================================
// SYSTEM A: SURFACE SCULPTURE PARTICLES (96.2% of active population)
// - Permanent reference position (aRestPos) + FBO bounded displacement
// - PLUS direct real-time cursor uniform response for guaranteed instant feel
//   on every GPU/driver (zero lag, zero chance of appearing static!)
// - Zero dark outline, crisp cool metallic silver-white material
// =========================================================================
export const PARTICLE_RENDER_VERT = /* glsl */ `
  precision highp float;

  attribute vec2 aSimUv;
  attribute vec4 aRestPos; // xyz = permanent original position, w = active flag
  attribute vec4 aAttr;    // x = lum, y = sizeBase, z = rimWeight, w = seed
  attribute vec4 aNorm;    // xyz = surface normal, w = faceStability

  uniform sampler2D uDispTex; // xyz = FBO bounded displacement, w = energy
  uniform float uPixelRatio;
  uniform float uBaseSize;
  uniform float uTime;
  uniform float uIntro;
  uniform vec2 uLightDir;

  // Explicit live cursor uniforms passed directly into the render shader every frame
  uniform vec3 uMouse;
  uniform vec3 uMouseVelocity;
  uniform float uInteractionRadius;
  uniform float uInteractionStrength;
  uniform float uReturnStrength;
  uniform float uMouseActive;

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

    vec4 dispData = texture2D(uDispTex, aSimUv);
    vec3 disp = dispData.xyz;
    float energy = dispData.w;

    vec3 rest = aRestPos.xyz;
    float lum = aAttr.x;
    float sizeBase = aAttr.y;
    float rim = aAttr.z;
    float seed = aAttr.w;
    vec3 nrm = normalize(aNorm.xyz + vec3(0.0, 0.0, 0.001));
    float faceStab = aNorm.w;

    // Guaranteed immediate GPU radial/velocity displacement right in the vertex shader
    // (blends seamlessly with FBO spring-curl trails so interaction NEVER feels laggy or dead!)
    if (uMouseActive > 0.01) {
      vec3 dVec = rest - uMouse;
      float distXY = length(dVec.xy);
      float inf = smoothstep(uInteractionRadius, 0.0, distXY) * uMouseActive;
      if (inf > 0.002) {
        float zoneScale = mix(1.0, 0.50, faceStab) * (1.0 + rim * 0.35);
        vec3 rad = normalize(vec3(dVec.xy, 0.25 + nrm.z * 0.25) + vec3(1e-4));
        vec3 swirl = normalize(vec3(-dVec.y, dVec.x, 0.12) + vec3(1e-4));
        float spd = min(length(uMouseVelocity.xy), 2.5);
        vec3 directPush = (rad * 0.58 + swirl * 0.22) * (0.022 + spd * 0.016) * uInteractionStrength
                        + uMouseVelocity * 0.012 * uInteractionStrength;
        disp += directPush * inf * zoneScale;
        energy = max(energy, clamp(inf * (0.55 + spd * 0.25), 0.0, 1.0));
      }
    }

    // Hard mathematical safety cap — zero explosion possible!
    float maxDisp = mix(0.095, 0.046, faceStab) + rim * 0.026;
    float dLen = length(disp);
    if (dLen > 1e-5) {
      disp *= softCap(dLen, maxDisp) / dLen;
    }

    vec3 pos = rest + disp;

    // Subtle cool metallic directional specular highlights
    vec3 keyLight = normalize(vec3(uLightDir.x * 0.55 - 0.18, 0.48 + uLightDir.y * 0.25, 0.85));
    vec3 rimLight = normalize(vec3(0.55, 0.25, 0.65));
    float spec1 = pow(max(dot(reflect(-keyLight, nrm), vec3(0.0, 0.0, 1.0)), 0.0), 12.0);
    float spec2 = pow(max(dot(reflect(-rimLight, nrm), vec3(0.0, 0.0, 1.0)), 0.0), 18.0);
    float spec = (spec1 * 0.6 + spec2 * 0.4) * (0.35 + 0.65 * lum);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float viewDist = max(-mvPos.z, 0.3);

    // Controlled metallic bead size: crisp at rest, tasteful +22% lift when rippling under cursor
    float ptSize = uBaseSize * sizeBase * (1.0 + energy * 0.22);
    gl_PointSize = clamp(ptSize * uPixelRatio * (1.75 / viewDist), 1.0, 10.5 * uPixelRatio);

    float introAlpha = mix(0.86, 1.0, smoothstep(0.0, 1.0, uIntro));
    float baseAlpha = mix(0.92, 1.0, lum * 0.45 + rim * 0.55) * introAlpha;
    float glint = 0.96 + 0.04 * sin(uTime * 1.15 + seed * 18.0);

    vLum = lum * glint;
    vEnergy = energy;
    vRim = rim;
    vSpec = spec;
    vFaceStab = faceStab;
    vAlpha = clamp(baseAlpha, 0.0, 1.0);

    gl_Position = projectionMatrix * mvPos;
  }
`;

export const PARTICLE_RENDER_FRAG = /* glsl */ `
  precision highp float;

  varying float vLum;
  varying float vEnergy;
  varying float vRim;
  varying float vSpec;
  varying float vFaceStab;
  varying float vAlpha;
  varying float vActive;

  void main() {
    if (vActive < 0.5) discard;

    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;

    float core = 1.0 - smoothstep(0.20, 0.49, d);
    float beadHighlight = exp(-d * d * 24.0) * 0.18;

    // Refined cool metallic silver ramp (preserves crisp shadows on dark t-shirt, eyes & brows)
    vec3 deepShadow   = vec3(0.052, 0.056, 0.068);
    vec3 slateMid     = vec3(0.38, 0.405, 0.455);
    vec3 brushedSilv  = vec3(0.70, 0.73, 0.79);
    vec3 brightChrome = vec3(0.94, 0.965, 1.0);

    vec3 col = mix(deepShadow, slateMid, smoothstep(0.02, 0.36, vLum));
    col = mix(col, brushedSilv, smoothstep(0.32, 0.68, vLum));
    col = mix(col, brightChrome, smoothstep(0.64, 0.98, vLum));

    // Subtle metallic specular sheen
    col += vec3(0.84, 0.90, 0.98) * (vSpec * 0.16 + beadHighlight * (0.3 + 0.7 * vLum));

    // Outermost silhouette particles stay bright seamless silver (zero dark outline!)
    float rimHighlight = pow(vRim, 1.6) * mix(0.58, 0.32, vFaceStab);
    col = mix(col, vec3(0.96, 0.98, 1.0), clamp(rimHighlight, 0.0, 0.78));

    // Luminous icy silver-platinum sheen when rippled by the cursor
    float eLift = pow(clamp(vEnergy, 0.0, 1.0), 0.95) * (0.32 + 0.24 * vRim) * (0.50 + 0.50 * vLum);
    col = mix(col, vec3(0.94, 0.975, 1.0), clamp(eLift, 0.0, 0.62));

    float finalAlpha = core * vAlpha;
    if (finalAlpha < 0.03) discard;

    gl_FragColor = vec4(col, finalAlpha);
  }
`;

// =========================================================================
// SYSTEM B: AMBIENT SILHOUETTE PARTICLES (3.8% of active population)
// =========================================================================
export const AMBIENT_RENDER_VERT = /* glsl */ `
  precision highp float;

  attribute vec4 aAmbPos;   // xyz = anchor near outer silhouette, w = normalized dist (0..1)
  attribute vec4 aAmbDir;   // xyz = outward unit normal, w = phase seed
  attribute vec4 aAmbStyle; // x = brightness, y = size, z = maxTravel, w = speed

  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uBaseSize;
  uniform float uIntro;
  uniform vec3 uMouse;
  uniform float uInteractionRadius;
  uniform float uMouseActive;

  varying float vBright;
  varying float vAlpha;

  void main() {
    float seed = aAmbDir.w;
    float speed = aAmbStyle.w;
    float maxTravel = aAmbStyle.z;
    float baseDist = aAmbPos.w;

    float life = fract(uTime * speed + seed);
    float fadeIn = smoothstep(0.0, 0.22, life);
    float fadeOut = 1.0 - smoothstep(0.58, 1.0, life);
    float lifeAlpha = fadeIn * fadeOut;

    float travel = smoothstep(0.0, 1.0, life) * maxTravel;
    float sway = sin(uTime * 0.68 + seed * 31.4) * 0.008;
    vec3 tangent = vec3(-aAmbDir.y, aAmbDir.x, 0.0);
    vec3 pos = aAmbPos.xyz + aAmbDir.xyz * travel + tangent * sway;

    // Gentle bounded cursor breeze on nearby ambient dust
    float boost = 0.0;
    if (uMouseActive > 0.01) {
      vec3 d = pos - uMouse;
      float dist = length(d.xy);
      float inf = smoothstep(uInteractionRadius * 1.15, 0.0, dist) * uMouseActive;
      pos += normalize(vec3(d.xy, 0.15) + vec3(1e-4)) * inf * 0.048;
      boost = inf * 0.25;
    }

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float viewDist = max(-mvPos.z, 0.3);

    float size = uBaseSize * aAmbStyle.y * mix(0.68, 0.96, lifeAlpha + boost * 0.4);
    gl_PointSize = clamp(size * uPixelRatio * (1.75 / viewDist), 1.0, 6.5 * uPixelRatio);

    float distFade = 1.0 - smoothstep(0.35, 1.0, baseDist);
    float introFade = smoothstep(0.0, 0.85, uIntro);

    vBright = clamp(aAmbStyle.x + boost, 0.0, 1.0);
    vAlpha = clamp((lifeAlpha * mix(0.42, 0.86, distFade) * 0.8 + boost * 0.2) * introFade, 0.0, 0.88);

    gl_Position = projectionMatrix * mvPos;
  }
`;

export const AMBIENT_RENDER_FRAG = /* glsl */ `
  precision highp float;

  varying float vBright;
  varying float vAlpha;

  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;

    float soft = exp(-d * d * 12.0);
    float core = 1.0 - smoothstep(0.12, 0.44, d);
    float shape = max(core * 0.65, soft * 0.9);

    vec3 silverCol = mix(vec3(0.68, 0.74, 0.84), vec3(0.95, 0.975, 1.0), vBright);
    float alpha = shape * vAlpha;
    if (alpha < 0.02) discard;

    gl_FragColor = vec4(silverCol, alpha);
  }
`;
