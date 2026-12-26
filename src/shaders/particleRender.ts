// =========================================================================
// SYSTEM A: SURFACE SCULPTURE PARTICLES (96.2% of active population)
// - Anchored strictly to permanent originalPosition (aRestPos)
// - currentPosition = aRestPos + boundedDisplacement
// - Refined monochrome metallic silver material — NO overexposure or white cloud
// =========================================================================
export const PARTICLE_RENDER_VERT = /* glsl */ `
  precision highp float;

  attribute vec2 aSimUv;
  attribute vec4 aRestPos; // xyz = permanent original position, w = active flag
  attribute vec4 aAttr;    // x = lum, y = sizeBase, z = rimWeight, w = seed
  attribute vec4 aNorm;    // xyz = surface normal, w = faceStability

  uniform sampler2D uDispTex; // xyz = bounded displacement, w = energy
  uniform float uPixelRatio;
  uniform float uBaseSize;
  uniform float uTime;
  uniform float uIntro;
  uniform vec2 uLightDir;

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

    vec4 dispData = texture2D(uDispTex, aSimUv);
    vec3 disp = dispData.xyz;
    float energy = dispData.w;

    // Permanent reference position + strictly bounded displacement
    vec3 pos = aRestPos.xyz + disp;

    float lum = aAttr.x;
    float sizeBase = aAttr.y;
    float rim = aAttr.z;
    float seed = aAttr.w;
    vec3 nrm = normalize(aNorm.xyz + vec3(0.0, 0.0, 0.001));
    float faceStab = aNorm.w;

    // Subtle cool metallic directional specular highlights
    vec3 keyLight = normalize(vec3(uLightDir.x * 0.55 - 0.18, 0.48 + uLightDir.y * 0.25, 0.85));
    vec3 rimLight = normalize(vec3(0.55, 0.25, 0.65));
    float spec1 = pow(max(dot(reflect(-keyLight, nrm), vec3(0.0, 0.0, 1.0)), 0.0), 12.0);
    float spec2 = pow(max(dot(reflect(-rimLight, nrm), vec3(0.0, 0.0, 1.0)), 0.0), 18.0);
    float spec = (spec1 * 0.6 + spec2 * 0.4) * (0.35 + 0.65 * lum);

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float viewDist = max(-mvPos.z, 0.3);

    // Controlled particle sizing: crisp & tight at rest, only +14% lift on active shimmer
    // (Prevents giant blurry overlapping white cloud!)
    float ptSize = uBaseSize * sizeBase * (1.0 + energy * 0.14);
    gl_PointSize = clamp(ptSize * uPixelRatio * (1.75 / viewDist), 1.0, 9.5 * uPixelRatio);

    // Subtle steady settle alpha on initial load (portrait is immediately visible!)
    float introAlpha = mix(0.82, 1.0, smoothstep(0.0, 1.0, uIntro));
    float baseAlpha = mix(0.90, 0.99, lum * 0.5 + rim * 0.5) * introAlpha;

    // Tiny gentle metallic glint variation (no flickering noise!)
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

    // Crisp granular metallic bead with clean antialiased edge
    float core = 1.0 - smoothstep(0.20, 0.49, d);
    float beadHighlight = exp(-d * d * 24.0) * 0.16;

    // Sophisticated cool silver-white metallic ramp (preserves deep shadows on shirt, eyes, brows)
    vec3 deepShadow   = vec3(0.048, 0.052, 0.064);
    vec3 slateMid     = vec3(0.36, 0.385, 0.43);
    vec3 brushedSilv  = vec3(0.68, 0.71, 0.77);
    vec3 brightChrome = vec3(0.93, 0.955, 0.99);

    vec3 col = mix(deepShadow, slateMid, smoothstep(0.02, 0.36, vLum));
    col = mix(col, brushedSilv, smoothstep(0.32, 0.68, vLum));
    col = mix(col, brightChrome, smoothstep(0.64, 0.98, vLum));

    // Subtle metallic specular & crisp bead center sheen
    col += vec3(0.84, 0.89, 0.96) * (vSpec * 0.15 + beadHighlight * (0.28 + 0.72 * vLum));

    // Bright reflective silver silhouette edge (matches hero screenshot halo!)
    float rimHighlight = pow(vRim, 1.85) * mix(0.38, 0.22, vFaceStab);
    col = mix(col, vec3(0.95, 0.975, 1.0), clamp(rimHighlight, 0.0, 0.62));

    // Restrained platinum sheen lift when gently rippled (NEVER blows out dark areas to pure white!)
    float eLift = pow(clamp(vEnergy, 0.0, 1.0), 1.1) * (0.22 + 0.20 * vRim) * (0.45 + 0.55 * vLum);
    col = mix(col, vec3(0.92, 0.955, 1.0), clamp(eLift, 0.0, 0.48));

    float finalAlpha = core * vAlpha;
    if (finalAlpha < 0.03) discard;

    gl_FragColor = vec4(col, finalAlpha);
  }
`;

// =========================================================================
// SYSTEM B: AMBIENT SILHOUETTE PARTICLES (3.8% of active population)
// - Independent particle system hugging strictly the narrow outer boundary
// - Slow outward drift of short bounded distance (0.018..0.056)
// - Smooth fade-in -> drift -> fade-out cycle, restrained silver brightness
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
  uniform vec3 uMousePos;
  uniform float uMouseActive;

  varying float vBright;
  varying float vAlpha;

  void main() {
    float seed = aAmbDir.w;
    float speed = aAmbStyle.w;
    float maxTravel = aAmbStyle.z;
    float baseDist = aAmbPos.w;

    // Continuous smooth lifecycle (0..1): starts close to silhouette, drifts slowly out short distance, fades cleanly
    float life = fract(uTime * speed + seed);
    float fadeIn = smoothstep(0.0, 0.22, life);
    float fadeOut = 1.0 - smoothstep(0.58, 1.0, life);
    float lifeAlpha = fadeIn * fadeOut;

    // Outward bounded drift + gentle slow tangential float
    float travel = smoothstep(0.0, 1.0, life) * maxTravel;
    float sway = sin(uTime * 0.65 + seed * 31.4) * 0.008;
    vec3 tangent = vec3(-aAmbDir.y, aAmbDir.x, 0.0);
    vec3 pos = aAmbPos.xyz + aAmbDir.xyz * travel + tangent * sway;

    // Subtle bounded cursor breeze nudge (strictly capped!)
    if (uMouseActive > 0.01) {
      vec3 d = pos - uMousePos;
      float dist = length(d.xy);
      float inf = smoothstep(0.18, 0.0, dist) * uMouseActive;
      pos += normalize(vec3(d.xy, 0.15) + vec3(1e-4)) * inf * 0.018;
    }

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    float viewDist = max(-mvPos.z, 0.3);

    float size = uBaseSize * aAmbStyle.y * mix(0.68, 0.92, lifeAlpha);
    gl_PointSize = clamp(size * uPixelRatio * (1.75 / viewDist), 1.0, 6.0 * uPixelRatio);

    // Taper smoothly with distance so outer band stays tight and restrained
    float distFade = 1.0 - smoothstep(0.35, 1.0, baseDist);
    float introFade = smoothstep(0.0, 0.85, uIntro);

    vBright = aAmbStyle.x;
    vAlpha = clamp(lifeAlpha * mix(0.38, 0.82, distFade) * 0.78 * introFade, 0.0, 0.82);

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

    vec3 silverCol = mix(vec3(0.62, 0.68, 0.78), vec3(0.92, 0.95, 1.0), vBright);
    float alpha = shape * vAlpha;
    if (alpha < 0.02) discard;

    gl_FragColor = vec4(silverCol, alpha);
  }
`;
