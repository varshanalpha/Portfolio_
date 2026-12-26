// Shared GLSL fullscreen quad vertex shader for FBO ping-pong simulation
export const SIM_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Smooth 3D Simplex Noise + Divergence-Free Curl Noise (bounded low-amplitude use only)
const SIMPLEX_CURL_GLSL = /* glsl */ `
  vec4 permute(vec4 x) {
    return mod(((x * 34.0) + 1.0) * x, 289.0);
  }
  vec4 taylorInvSqrt(vec4 r) {
    return 1.79284291400159 - 0.85373472095314 * r;
  }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);

    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);

    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + 2.0 * C.xxx;
    vec3 x3 = x0 - 1.0 + 3.0 * C.xxx;

    i = mod(i, 289.0);
    vec4 p = permute(permute(permute(
               i.z + vec4(0.0, i1.z, i2.z, 1.0))
             + i.y + vec4(0.0, i1.y, i2.y, 1.0))
             + i.x + vec4(0.0, i1.x, i2.x, 1.0));

    float n_ = 1.0 / 7.0;
    vec3 ns = n_ * D.wyz - D.xzx;

    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);

    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);

    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);

    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));

    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);

    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;

    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }

  vec3 snoiseVec3(vec3 x) {
    return vec3(
      snoise(x),
      snoise(vec3(x.y - 19.1, x.z + 33.4, x.x + 47.2)),
      snoise(vec3(x.z + 74.2, x.x - 124.5, x.y + 99.4))
    );
  }

  vec3 curlNoise(vec3 p) {
    const float e = 0.09;
    vec3 px0 = snoiseVec3(p - vec3(e, 0.0, 0.0));
    vec3 px1 = snoiseVec3(p + vec3(e, 0.0, 0.0));
    vec3 py0 = snoiseVec3(p - vec3(0.0, e, 0.0));
    vec3 py1 = snoiseVec3(p + vec3(0.0, e, 0.0));
    vec3 pz0 = snoiseVec3(p - vec3(0.0, 0.0, e));
    vec3 pz1 = snoiseVec3(p + vec3(0.0, 0.0, e));

    float x = py1.z - py0.z - pz1.y + pz0.y;
    float y = pz1.x - pz0.x - px1.z + px0.z;
    float z = px1.y - px0.y - py1.x + py0.x;
    return normalize(vec3(x, y, z) + vec3(1e-5));
  }
`;

// SYSTEM A — BOUNDED DISPLACEMENT VELOCITY SHADER
// Architecture: currentPosition = originalPosition + boundedDisplacement
// - Stores DISPLACEMENT (relative to rest), NEVER unbounded absolute position.
// - NO positive feedback loop between energy and spring/curl force.
// - Every particle stays permanently anchored to its silhouette reference point.
export const VEL_SIM_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uDispTex;  // xyz = bounded displacement from rest, w = energy (0..1)
  uniform sampler2D uVelTex;   // xyz = velocity, w = phase
  uniform sampler2D uRestTex;  // xyz = permanent reference position, w = active flag (1 or 0)
  uniform sampler2D uAttrTex;  // x = lum, y = size, z = rimWeight, w = seed
  uniform sampler2D uNormTex;  // xyz = surface normal, w = faceStability

  uniform float uTime;
  uniform float uDt;
  uniform vec3 uMousePos;
  uniform vec3 uMouseVel;
  uniform float uMouseActive;
  uniform vec3 uRipplePos;
  uniform float uRipplePower;

  varying vec2 vUv;

  ${SIMPLEX_CURL_GLSL}

  void main() {
    vec4 restData = texture2D(uRestTex, vUv);
    if (restData.w < 0.5) {
      gl_FragColor = vec4(0.0);
      return;
    }

    vec4 dispData = texture2D(uDispTex, vUv);
    vec4 velData  = texture2D(uVelTex, vUv);
    vec4 attrData = texture2D(uAttrTex, vUv);
    vec4 normData = texture2D(uNormTex, vUv);

    vec3 disp = dispData.xyz;
    vec3 vel  = velData.xyz;
    float phase = velData.w;

    vec3 rest = restData.xyz;
    float rimW = attrData.z;
    float seed = attrData.w;
    vec3 surfN = normData.xyz;
    float faceStab = normData.w;

    float dt = clamp(uDt, 0.004, 0.028);

    // 1. Subtle low-amplitude harmonic surface target offset (sculpture gently breathes)
    // Face center barely moves (~0.001) so eyes/nose/lips remain razor sharp.
    float t = uTime * 0.65 + seed * 6.283185;
    float idleAmp = mix(0.0028, 0.0009, faceStab) + rimW * 0.0026;
    vec3 microWave = curlNoise(rest * 3.1 + vec3(uTime * 0.14, -uTime * 0.11, 0.0));
    vec3 targetDisp = microWave * idleAmp + vec3(sin(t) * 0.0005, cos(t * 0.85) * 0.0005, 0.0);

    // 2. Gentle traveling edge shimmer wave (subtle diagonal sheen every 5.4s)
    // Only nudges the outer silhouette rim slightly — keeps face completely stable!
    float waveT = fract(uTime / 5.4);
    float wavePos = mix(-0.85, 0.85, waveT);
    float waveCoord = rest.x * 0.72 + rest.y * 0.69;
    float waveBand = exp(-pow((waveCoord - wavePos) / 0.12, 2.0)) * sin(waveT * 3.14159265);
    float edgeMask = clamp(rimW * 1.1 + (1.0 - faceStab) * 0.35, 0.0, 1.0);
    if (waveBand > 0.02) {
      vec3 edgeOut = normalize(vec3(rest.x, rest.y * 0.35 + 0.12, 0.35) + vec3(1e-4));
      targetDisp += (edgeOut * 0.65 + microWave * 0.35) * waveBand * edgeMask * 0.0075;
    }

    // 3. ALWAYS-STRONG damped spring returning directly to targetDisp (ZERO weakening!)
    float springK = mix(22.0, 34.0, faceStab) * mix(1.0, 0.78, rimW);
    vec3 acc = (targetDisp - disp) * springK;

    // 4. Controlled, localized cursor ripple (gentle liquid-silver sculpture response)
    float mSpeed = min(length(uMouseVel.xy), 1.6);
    if (uMouseActive > 0.01) {
      vec3 dVec = rest - uMousePos;
      float distXY = length(dVec.xy);
      float radius = 0.145;
      float inf = smoothstep(radius, 0.0, distXY) * uMouseActive;
      if (inf > 0.005) {
        vec3 radial = normalize(vec3(dVec.xy, 0.25 + surfN.z * 0.35) + vec3(1e-4));
        vec3 swirl  = normalize(vec3(-dVec.y, dVec.x, 0.15) + vec3(1e-4));
        vec3 cDir   = curlNoise(rest * 4.0 + vec3(uTime * 0.45, seed * 0.4, 0.0));
        // Face receives softer displacement than hair/shoulders/rim to preserve identity
        float zoneScale = mix(1.0, 0.46, faceStab) * (1.0 + rimW * 0.45);
        float forceMag = (0.28 + mSpeed * 0.55) * inf * zoneScale;
        acc += (radial * 0.38 + swirl * 0.26 + cDir * 0.36) * forceMag * 2.1;
        acc += uMouseVel * inf * zoneScale * 0.52;
      }
    }

    // 5. Gentle click/tap surface ripple (NO full-body explosion!)
    if (uRipplePower > 0.005) {
      vec3 rVec = rest - uRipplePos;
      float rDist = length(rVec.xy);
      float rRing = exp(-pow((rDist - (1.0 - uRipplePower) * 0.18) / 0.065, 2.0)) * uRipplePower;
      if (rRing > 0.005) {
        vec3 rDir = normalize(vec3(rVec.xy, 0.45) + vec3(1e-4));
        float zoneScale = mix(1.0, 0.48, faceStab);
        acc += rDir * rRing * zoneScale * 1.15;
      }
    }

    // 6. Frame-rate-independent smooth damping (zero jitter, zero oscillation blowup)
    vel += acc * dt;
    float damp = pow(0.84, dt * 60.0);
    vel *= damp;

    // Strict velocity cap
    float vLen = length(vel);
    if (vLen > 0.42) {
      vel *= 0.42 / vLen;
    }

    phase = fract(phase + dt * 0.18);
    gl_FragColor = vec4(vel, phase);
  }
`;

// SYSTEM A — BOUNDED DISPLACEMENT POSITION & ENERGY SHADER
// Soft-saturates displacement with tanh() so particles can NEVER leave the portrait!
export const DISP_SIM_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uDispTex;
  uniform sampler2D uVelTex;
  uniform sampler2D uRestTex;
  uniform sampler2D uAttrTex;
  uniform sampler2D uNormTex;

  uniform float uTime;
  uniform float uDt;
  uniform vec3 uMousePos;
  uniform float uMouseActive;
  uniform vec3 uRipplePos;
  uniform float uRipplePower;

  varying vec2 vUv;

  // Smooth hyperbolic-tangent soft saturation (no abrupt wall clamp, zero jumps)
  float softCap(float x, float maxVal) {
    float e2 = exp(clamp(2.0 * x / max(maxVal, 1e-4), -16.0, 16.0));
    return maxVal * ((e2 - 1.0) / (e2 + 1.0));
  }

  void main() {
    vec4 restData = texture2D(uRestTex, vUv);
    if (restData.w < 0.5) {
      gl_FragColor = vec4(0.0);
      return;
    }

    vec4 dispData = texture2D(uDispTex, vUv);
    vec4 velData  = texture2D(uVelTex, vUv);
    vec4 attrData = texture2D(uAttrTex, vUv);
    vec4 normData = texture2D(uNormTex, vUv);

    vec3 disp = dispData.xyz;
    float energy = dispData.w;
    vec3 vel = velData.xyz;

    vec3 rest = restData.xyz;
    float rimW = attrData.z;
    float faceStab = normData.w;

    float dt = clamp(uDt, 0.004, 0.028);
    disp += vel * dt;

    // Hard mathematical displacement envelope around permanent reference position:
    // - Face (eyes/nose/lips): max 0.015 (~1.5% of portrait height!)
    // - Body/hair/blazer:      max 0.026 (~2.6% of portrait height)
    // - Outer rim edge:        max 0.038 (~3.8% of portrait height)
    float maxDisp = mix(0.026, 0.015, faceStab) + rimW * 0.012;
    float dLen = length(disp);
    if (dLen > 1e-5) {
      float capped = softCap(dLen, maxDisp);
      disp *= capped / dLen;
    }

    // Subtle metallic highlight energy (0..1) — NEVER triggers runaway feedback!
    float moveE = clamp((dLen / maxDisp) * 0.72 + length(vel) * 1.45, 0.0, 1.0);

    // Subtle sheen wave highlight along portrait edges
    float waveT = fract(uTime / 5.4);
    float wavePos = mix(-0.85, 0.85, waveT);
    float waveCoord = rest.x * 0.72 + rest.y * 0.69;
    float waveE = exp(-pow((waveCoord - wavePos) / 0.13, 2.0)) * sin(waveT * 3.14159265) * (0.20 + 0.42 * rimW);

    // Localized cursor metallic highlight
    float mE = 0.0;
    if (uMouseActive > 0.01) {
      float mDist = length(rest.xy - uMousePos.xy);
      mE = smoothstep(0.16, 0.0, mDist) * uMouseActive * 0.42;
    }

    // Gentle click ripple highlight
    float rE = 0.0;
    if (uRipplePower > 0.01) {
      float rDist = length(rest.xy - uRipplePos.xy);
      rE = exp(-pow((rDist - (1.0 - uRipplePower) * 0.18) / 0.075, 2.0)) * uRipplePower * 0.65;
    }

    float targetE = clamp(max(max(moveE, waveE), max(mE, rE)), 0.0, 1.0);
    float rate = targetE > energy ? 9.0 : 3.2;
    energy = mix(energy, targetE, clamp(dt * rate, 0.0, 1.0));

    gl_FragColor = vec4(disp, energy);
  }
`;
