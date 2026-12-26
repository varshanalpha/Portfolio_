// Custom GLSL shaders for rendering the 65,536 metallic silver particles
// Combines crisp monochrome identity at rest (hero screenshot) with incandescent
// icy silver-white energy flares when particles swirl/disperse (Igloo.inc reference video)

export const PARTICLE_RENDER_VERT = /* glsl */ `
  precision highp float;

  attribute vec2 aSimUv;
  attribute vec4 aRestPos; // xyz = rest, w = layer (0 surf, 1 halo, 2 dust)
  attribute vec4 aAttr;    // x = lum, y = sizeBase, z = rimWeight, w = seed
  attribute vec4 aNorm;    // xyz = surface normal, w = faceMask

  uniform sampler2D uPosTex;
  uniform sampler2D uVelTex;
  uniform float uPixelRatio;
  uniform float uBaseSize;
  uniform float uTime;
  uniform float uIntro;
  uniform vec2 uLightDir;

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
    vec4 posData = texture2D(uPosTex, aSimUv);
    vec4 velData = texture2D(uVelTex, aSimUv);

    vec3 pos = posData.xyz;
    float energy = posData.w;
    vec3 vel = velData.xyz;

    float layer = aRestPos.w;
    float lum = aAttr.x;
    float sizeBase = aAttr.y;
    float rim = aAttr.z;
    float seed = aAttr.w;
    vec3 nrm = normalize(aNorm.xyz + vec3(0.0, 0.0, 0.001));
    float faceMask = aNorm.w;

    // Gentle 3D metallic sheen lighting using surface normal
    vec3 light1 = normalize(vec3(uLightDir.x * 0.65 - 0.15, 0.48 + uLightDir.y * 0.35, 0.85));
    vec3 light2 = normalize(vec3(0.55, 0.25, 0.65));
    float diff = max(dot(nrm, light1), 0.0);
    float spec1 = pow(max(dot(reflect(-light1, nrm), vec3(0.0, 0.0, 1.0)), 0.0), 10.0);
    float spec2 = pow(max(dot(reflect(-light2, nrm), vec3(0.0, 0.0, 1.0)), 0.0), 16.0);
    float spec = (spec1 * 0.65 + spec2 * 0.35) * (0.45 + 0.55 * lum) + diff * 0.08;

    // Subtle twinkle on halo and void dust specks
    float twinkle = 0.72 + 0.28 * sin(uTime * (1.8 + seed * 3.1) + seed * 42.0);
    float spd = length(vel);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float viewDist = max(-mvPosition.z, 0.25);

    // Sizing strategy:
    // - Surface particles stay tight and crisp at rest so eyes/lips/brows remain razor sharp
    // - Energized / moving particles blossom slightly larger into glowing silver-white dust sparks
    float ptSize = uBaseSize * sizeBase;
    if (layer > 0.5 && layer < 1.5) {
      // Halo fuzz hugging silhouette edge
      ptSize *= (0.78 + 0.35 * twinkle + energy * 0.95);
    } else if (layer >= 1.5) {
      // Ambient floating void silver dust
      ptSize *= (0.68 + 0.42 * twinkle + energy * 0.55);
    } else {
      // Main portrait surface sculpture
      ptSize *= (1.0 + energy * 0.92 + min(spd * 0.22, 0.45));
    }

    gl_PointSize = clamp(ptSize * uPixelRatio * (1.75 / viewDist), 1.0, 26.0 * uPixelRatio);

    float introAlpha = smoothstep(0.0, 0.65, uIntro + seed * 0.22);
    float baseAlpha = 1.0;
    if (layer > 0.5 && layer < 1.5) {
      baseAlpha = mix(0.42, 0.95, twinkle) + energy * 0.25;
    } else if (layer >= 1.5) {
      baseAlpha = mix(0.28, 0.88, twinkle);
    } else {
      baseAlpha = mix(0.92, 1.0, lum * 0.6 + rim * 0.4);
    }

    vLum = lum;
    vEnergy = energy;
    vLayer = layer;
    vRim = rim;
    vSeed = seed;
    vSpec = spec;
    vFaceMask = faceMask;
    vAlpha = clamp(baseAlpha * introAlpha, 0.0, 1.0);
    vTwinkle = twinkle;

    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const PARTICLE_RENDER_FRAG = /* glsl */ `
  precision highp float;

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
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;

    // Sharp metallic core with soft luminous outer halo (especially when energized!)
    float sharpCore = 1.0 - smoothstep(0.14, 0.46, d);
    float softHalo  = exp(-d * d * 13.5);
    float hotCenter = exp(-d * d * 36.0);

    // Shape morphs from crisp solid silver grain at rest -> soft glowing diamond spark when moving
    float shape = mix(sharpCore, max(sharpCore * 0.65, softHalo), clamp(vEnergy * 0.85, 0.0, 1.0));
    if (vLayer >= 0.5) {
      shape = max(sharpCore * 0.45, softHalo * 0.95);
    }

    // 1. Resting monochrome metallic silver color (exact fidelity to hero screenshot!)
    vec3 darkGraphite = vec3(0.055, 0.060, 0.072);
    vec3 midSilver    = vec3(0.60, 0.635, 0.69);
    vec3 brightSilver = vec3(0.95, 0.97, 1.0);

    vec3 restCol = mix(darkGraphite, midSilver, smoothstep(0.02, 0.58, vLum));
    restCol = mix(restCol, brightSilver, smoothstep(0.52, 0.98, vLum));

    // Subtle crisp metallic micro-sparkle sheen
    float glint = pow(max(vTwinkle, 0.0), 4.0) * 0.09 * vLum;
    restCol += vec3(0.85, 0.90, 0.98) * (vSpec * 0.14 + glint);

    // Intense cool silver-white silhouette rim highlight (exact aura from hero screenshot!)
    float rimGlow = pow(vRim, 1.8) * (0.28 + 0.14 * (1.0 - vFaceMask));
    restCol = mix(restCol, vec3(0.96, 0.98, 1.0), clamp(rimGlow, 0.0, 0.72));

    // 2. Energized / Dispersed icy silver-white glow (exact Igloo.inc reference video flare!)
    vec3 iceGlow   = vec3(0.76, 0.88, 1.0);
    vec3 whiteHot  = vec3(1.0, 1.0, 1.0);
    float energyFlare = pow(clamp(vEnergy, 0.0, 1.0), 0.78);
    vec3 activeCol = mix(iceGlow, whiteHot, clamp(hotCenter * 0.85 + energyFlare * 0.45, 0.0, 1.0));

    vec3 col = mix(restCol, activeCol, clamp(energyFlare * (vLayer >= 0.5 ? 0.92 : 0.88), 0.0, 1.0));

    // Subtle crystalline sparkle on halo & ambient dust
    if (vLayer >= 0.5) {
      vec3 dustBase = mix(vec3(0.72, 0.78, 0.88), vec3(0.98, 0.99, 1.0), vLum);
      col = mix(dustBase, activeCol, energyFlare * 0.85);
      col += vec3(hotCenter * 0.35);
    }

    float finalAlpha = shape * vAlpha;
    if (finalAlpha < 0.02) discard;

    gl_FragColor = vec4(col, finalAlpha);
  }
`;
