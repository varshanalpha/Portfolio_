// Shared GLSL fullscreen quad vertex shader for FBO ping-pong simulation
export const SIM_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Smooth 3D Simplex Noise + Divergence-Free Curl Noise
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

// SYSTEM A — BOUNDED MOUSE-REACTIVE VELOCITY SHADER
// Guaranteed:
//   - Clearly visible, immediate cursor repulsion + curl swirl + velocity wake!
//   - ZERO runaway feedback loop (springK is constant & strong).
//   - Smooth tanh() soft-cap keeps portrait silhouette intact at all times!
export const VEL_SIM_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uDispTex;  // xyz = bounded displacement from rest, w = energy (0..1)
  uniform sampler2D uVelTex;   // xyz = velocity, w = phase
  uniform sampler2D uRestTex;  // xyz = permanent reference position, w = active flag
  uniform sampler2D uAttrTex;  // x = lum, y = size, z = rimWeight, w = seed
  uniform sampler2D uNormTex;  // xyz = surface normal, w = faceStability

  uniform float uTime;
  uniform float uDt;
  uniform vec3 uMouse;
  uniform vec3 uMouseVelocity;
  uniform float uInteractionRadius;
  uniform float uInteractionStrength;
  uniform float uReturnStrength;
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

    // 1. Subtle breathing micro-oscillation so portrait feels subtly alive even when mouse rests
    float t = uTime * 0.72 + seed * 6.283185;
    float idleAmp = mix(0.0032, 0.0010, faceStab) + rimW * 0.0030;
    vec3 microWave = curlNoise(rest * 3.0 + vec3(uTime * 0.16, -uTime * 0.12, 0.0));
    vec3 targetDisp = microWave * idleAmp + vec3(sin(t) * 0.0005, cos(t * 0.85) * 0.0005, 0.0);

    // 2. Subtle traveling sheen wave grazing outer silhouette edges
    float waveT = fract(uTime / 5.4);
    float wavePos = mix(-0.85, 0.85, waveT);
    float waveCoord = rest.x * 0.72 + rest.y * 0.69;
    float waveBand = exp(-pow((waveCoord - wavePos) / 0.13, 2.0)) * sin(waveT * 3.14159265);
    float edgeMask = clamp(rimW * 1.15 + (1.0 - faceStab) * 0.35, 0.0, 1.0);
    if (waveBand > 0.02) {
      vec3 edgeOut = normalize(vec3(rest.x, rest.y * 0.35 + 0.12, 0.35) + vec3(1e-4));
      targetDisp += (edgeOut * 0.65 + microWave * 0.35) * waveBand * edgeMask * 0.011;
    }

    // 3. Constant damped spring returning directly to reference targetDisp (NEVER weakened!)
    float springK = uReturnStrength * mix(1.0, 1.55, faceStab) * mix(1.0, 0.80, rimW);
    vec3 acc = (targetDisp - disp) * springK;

    // 4. VISIBLY RESPONSIVE localized cursor force (radial push + swirl + cursor velocity wake!)
    float mSpeed = min(length(uMouseVelocity.xy), 2.5);
    if (uMouseActive > 0.01) {
      vec3 dVec = rest - uMouse;
      float distXY = length(dVec.xy);
      float radius = uInteractionRadius + min(mSpeed * 0.035, 0.055);
      float inf = smoothstep(radius, 0.0, distXY);
      inf = inf * inf * (1.6 - 0.6 * inf) * uMouseActive; // crisp punchy falloff

      if (inf > 0.002) {
        vec3 radial = normalize(vec3(dVec.xy, 0.24 + surfN.z * 0.28) + vec3(1e-4));
        vec3 swirl  = normalize(vec3(-dVec.y, dVec.x, 0.18) + vec3(1e-4));
        vec3 cDir   = curlNoise(rest * 3.8 + vec3(uTime * 0.52, seed * 0.5, 0.0));
        // Face reacts smoothly (~0.52x) so ripple is clearly visible without distorting features;
        // Hair/shoulders/blazer flow ~1.0–1.4x around the cursor!
        float zoneScale = mix(1.05, 0.52, faceStab) * (1.0 + rimW * 0.38);
        float forceMag = (0.95 + mSpeed * 1.45) * uInteractionStrength * inf * zoneScale;
        acc += (radial * 0.52 + swirl * 0.26 + cDir * 0.28) * forceMag * 2.2;
        acc += uMouseVelocity * uInteractionStrength * inf * zoneScale * 1.35;
      }
    }

    // 5. Localized click/tap silver ripple ring
    if (uRipplePower > 0.005) {
      vec3 rVec = rest - uRipplePos;
      float rDist = length(rVec.xy);
      float rRing = exp(-pow((rDist - (1.0 - uRipplePower) * 0.24) / 0.075, 2.0)) * uRipplePower;
      if (rRing > 0.005) {
        vec3 rDir = normalize(vec3(rVec.xy, 0.42) + vec3(1e-4));
        float zoneScale = mix(1.0, 0.55, faceStab);
        acc += rDir * rRing * zoneScale * 2.6;
      }
    }

    // 6. Smooth frame-rate-independent damping
    vel += acc * dt;
    float damp = pow(0.875, dt * 60.0);
    vel *= damp;

    float vLen = length(vel);
    if (vLen > 1.15) {
      vel *= 1.15 / vLen;
    }

    phase = fract(phase + dt * 0.22);
    gl_FragColor = vec4(vel, phase);
  }
`;

// SYSTEM A — BOUNDED DISPLACEMENT POSITION & ENERGY SHADER
export const DISP_SIM_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uDispTex;
  uniform sampler2D uVelTex;
  uniform sampler2D uRestTex;
  uniform sampler2D uAttrTex;
  uniform sampler2D uNormTex;

  uniform float uTime;
  uniform float uDt;
  uniform vec3 uMouse;
  uniform float uInteractionRadius;
  uniform float uMouseActive;
  uniform vec3 uRipplePos;
  uniform float uRipplePower;

  varying vec2 vUv;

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

    // Smooth hyperbolic-tangent displacement envelope (clearly visible yet strictly bounded!):
    // - Face core:              max 0.044 (~34px silky ripple, snaps back crisp!)
    // - Hair/shoulders/blazer:  max 0.092 (~72px graceful flowing parting wave!)
    // - Outer rim edge:         max 0.118 (~92px wispy edge curl!)
    float maxDisp = mix(0.092, 0.044, faceStab) + rimW * 0.026;
    float dLen = length(disp);
    if (dLen > 1e-5) {
      float capped = softCap(dLen, maxDisp);
      disp *= capped / dLen;
    }

    // Metallic sheen energy (0..1)
    float moveE = clamp((dLen / maxDisp) * 0.9 + length(vel) * 1.1, 0.0, 1.0);

    float waveT = fract(uTime / 5.4);
    float wavePos = mix(-0.85, 0.85, waveT);
    float waveCoord = rest.x * 0.72 + rest.y * 0.69;
    float waveE = exp(-pow((waveCoord - wavePos) / 0.13, 2.0)) * sin(waveT * 3.14159265) * (0.20 + 0.42 * rimW);

    float mE = 0.0;
    if (uMouseActive > 0.01) {
      float mDist = length(rest.xy - uMouse.xy);
      mE = smoothstep(uInteractionRadius * 1.05, 0.0, mDist) * uMouseActive * 0.75;
    }

    float rE = 0.0;
    if (uRipplePower > 0.01) {
      float rDist = length(rest.xy - uRipplePos.xy);
      rE = exp(-pow((rDist - (1.0 - uRipplePower) * 0.24) / 0.085, 2.0)) * uRipplePower * 0.85;
    }

    float targetE = clamp(max(max(moveE, waveE), max(mE, rE)), 0.0, 1.0);
    float rate = targetE > energy ? 12.0 : 3.2;
    energy = mix(energy, targetE, clamp(dt * rate, 0.0, 1.0));

    gl_FragColor = vec4(disp, energy);
  }
`;
