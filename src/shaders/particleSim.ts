// Shared GLSL fullscreen quad vertex shader for FBO ping-pong simulation
export const SIM_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Fast, high-quality 3D Simplex Noise + Divergence-Free Curl Noise
const CURL_NOISE_GLSL = /* glsl */ `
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
    float s  = snoise(x);
    float s1 = snoise(vec3(x.y - 19.1, x.z + 33.4, x.x + 47.2));
    float s2 = snoise(vec3(x.z + 74.2, x.x - 124.5, x.y + 99.4));
    return vec3(s, s1, s2);
  }

  vec3 curlNoise(vec3 p) {
    const float e = 0.08;
    vec3 dx = vec3(e, 0.0, 0.0);
    vec3 dy = vec3(0.0, e, 0.0);
    vec3 dz = vec3(0.0, 0.0, e);

    vec3 px0 = snoiseVec3(p - dx);
    vec3 px1 = snoiseVec3(p + dx);
    vec3 py0 = snoiseVec3(p - dy);
    vec3 py1 = snoiseVec3(p + dy);
    vec3 pz0 = snoiseVec3(p - dz);
    vec3 pz1 = snoiseVec3(p + dz);

    float x = py1.z - py0.z - pz1.y + pz0.y;
    float y = pz1.x - pz0.x - px1.z + px0.z;
    float z = px1.y - px0.y - py1.x + py0.x;

    return normalize(vec3(x, y, z) + vec3(1e-5));
  }
`;

// Velocity FBO shader — Igloo.inc style spring-damper + curl-noise ribbons + cursor vortex + idle energy sweep
export const VEL_SIM_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uPosTex;
  uniform sampler2D uVelTex;
  uniform sampler2D uRestTex;
  uniform sampler2D uAttrTex;
  uniform sampler2D uNormTex;

  uniform float uTime;
  uniform float uDt;
  uniform vec3 uMousePos;       // local portrait coordinates
  uniform vec3 uMouseVel;       // local mouse velocity
  uniform float uMouseActive;   // 0..1 when cursor is moving / hovering near portrait
  uniform vec3 uBurstPos;       // click/tap burst position
  uniform float uBurstPower;    // decaying 1..0 impulse
  uniform float uIntro;         // 0 = dispersed cloud, 1 = fully formed portrait
  uniform float uScrollScatter; // 0..1 gentle scatter on scroll

  varying vec2 vUv;

  ${CURL_NOISE_GLSL}

  void main() {
    vec4 posData  = texture2D(uPosTex, vUv);
    vec4 velData  = texture2D(uVelTex, vUv);
    vec4 restData = texture2D(uRestTex, vUv);
    vec4 attrData = texture2D(uAttrTex, vUv);
    vec4 normData = texture2D(uNormTex, vUv);

    vec3 pos  = posData.xyz;
    float energy = posData.w;
    vec3 vel  = velData.xyz;
    float phase = velData.w;

    vec3 rest = restData.xyz;
    float layer = restData.w;      // 0 = surface, 1 = halo, 2 = ambient dust
    float rimW  = attrData.z;
    float seed  = attrData.w;
    vec3 surfN  = normData.xyz;
    float faceMask = normData.w;

    float dt = clamp(uDt, 0.004, 0.032);
    float introEase = smoothstep(0.0, 1.0, uIntro);

    // 1. Target rest position with very gentle living float for halo/dust layers
    vec3 target = rest;
    if (layer > 0.5 && layer < 1.5) {
      // Halo particles gently breathe along silhouette edge
      float t = uTime * 0.55 + seed * 6.2831;
      target += vec3(sin(t), cos(t * 0.85), sin(t * 0.6)) * 0.011;
    } else if (layer >= 1.5) {
      // Ambient void dust drifts gracefully upward and sideways
      float t = uTime * 0.24 + seed * 6.2831;
      target += vec3(
        sin(t * 0.9 + rest.y * 4.0) * 0.042,
        cos(t * 0.65 + rest.x * 3.0) * 0.038 + sin(uTime * 0.18 + seed * 12.0) * 0.018,
        sin(t * 0.5) * 0.035
      );
    }

    // Subtle scroll scatter when user scrolls down
    if (uScrollScatter > 0.001) {
      vec3 scCurl = curlNoise(rest * 3.2 + vec3(0.0, uTime * 0.25, seed * 2.0));
      target += scCurl * uScrollScatter * (0.28 + 0.35 * (1.0 - faceMask * 0.4));
    }

    vec3 acc = vec3(0.0);

    // 2. Spring-damper back to exact silhouette (stronger on face for crisp identity)
    float springK = 14.5;
    if (layer > 0.5 && layer < 1.5) {
      springK = 8.0;
    } else if (layer >= 1.5) {
      springK = 3.2;
    } else {
      springK = mix(13.0, 21.0, faceMask);
    }
    // Softer return when actively settling out of an energetic burst
    springK *= mix(1.0, 0.42, clamp(energy * 0.9, 0.0, 1.0));
    springK *= mix(0.28, 1.0, introEase);

    vec3 toHome = target - pos;
    acc += toHome * springK;

    // 3. Autonomous cinematic energy wave (keeps silhouette alive even when idle)
    // Gentle diagonal sweeping ribbon brushing edges, hair crest, and blazer shoulders
    float wavePeriod = 4.6;
    float waveT = fract(uTime / wavePeriod);
    float wavePos = mix(-0.92, 0.92, waveT);
    float waveCoord = rest.x * 0.78 + rest.y * 0.62;
    float waveBand = exp(-pow((waveCoord - wavePos) / 0.145, 2.0));
    // Fade wave in/out smoothly and focus on hair, edges, and shoulders (keep face crisp!)
    float waveEnvelope = sin(waveT * 3.14159265);
    float edgeBias = mix(0.18, 1.0, clamp(rimW * 1.45 + smoothstep(0.14, 0.50, rest.y) * 0.75 + (1.0 - faceMask) * 0.55, 0.0, 1.0));
    float idleWave = waveBand * waveEnvelope * edgeBias * introEase;

    if (idleWave > 0.015 && layer < 1.5) {
      vec3 waveCurl = curlNoise(pos * 4.4 + vec3(uTime * 0.32, -uTime * 0.24, seed * 0.8));
      // Slight gentle outward peel along silhouette rim
      vec3 outward = normalize(vec3(rest.x, rest.y * 0.45 + 0.15, 0.45) + 1e-4);
      acc += (waveCurl * 0.78 + outward * 0.36) * idleWave * (layer > 0.5 ? 2.6 : 1.05) * (0.45 + 0.55 * (1.0 - faceMask));
    }

    // 4. Micro living shimmer drift on resting rim particles (never flickers face)
    if (layer > 0.5 && layer < 1.5) {
      vec3 microC = curlNoise(pos * 5.2 + vec3(0.0, uTime * 0.22, 0.0));
      acc += microC * 0.24 * introEase;
    }

    // 5. Cursor sweep & swirl vortex (Igloo.inc signature motion!)
    float mouseSpeed = length(uMouseVel.xy);
    float effActive = uMouseActive * introEase;
    if (effActive > 0.001) {
      vec3 dVec = pos - uMousePos;
      // Use mostly XY proximity with generous Z reach so particles lift cleanly in 3D
      float distXY = length(dVec.xy);
      float radius = 0.21 + min(mouseSpeed * 0.08, 0.09);
      float influence = exp(-pow(distXY / radius, 2.0)) * effActive;

      if (influence > 0.004) {
        vec3 dir = normalize(vec3(dVec.xy, 0.18 + 0.25 * surfN.z) + vec3(1e-4));
        // Cohesive curl-noise ribbon along cursor wake
        vec3 cFlow = curlNoise(pos * 3.8 + vec3(uTime * 0.55, uTime * 0.35, seed * 0.5));
        // Perpendicular swirl around cursor vector
        vec3 swirl = normalize(vec3(-dVec.y, dVec.x, 0.22) + vec3(1e-4));
        // Directional push from cursor movement velocity
        vec3 pushDir = uMouseVel * 2.1;

        float strength = (2.4 + mouseSpeed * 12.5);
        // Individual variance creates wispy layered strands instead of a solid sphere cutout
        float strandVar = 0.45 + 0.95 * fract(seed * 7.31);
        vec3 force = dir * (strength * 0.48)
                   + pushDir * (1.25 + 0.55 * strandVar)
                   + swirl * (strength * 0.28)
                   + cFlow * (strength * 0.92);

        acc += force * influence * strandVar;
      }
    }

    // 6. Click / Tap radial curl shockwave burst
    if (uBurstPower > 0.005) {
      vec3 bVec = pos - uBurstPos;
      float bDist = length(bVec.xy);
      float bInf = exp(-pow(bDist / 0.34, 2.0)) * uBurstPower;
      if (bInf > 0.005) {
        vec3 bDir = normalize(vec3(bVec.xy, 0.32 + (seed - 0.5) * 0.6) + vec3(1e-4));
        vec3 bCurl = curlNoise(pos * 4.2 + vec3(uTime * 0.9, seed * 3.0, 0.0));
        float burstVar = 0.6 + 0.9 * fract(seed * 5.17);
        acc += (bDir * 9.5 + bCurl * 7.2) * bInf * burstVar;
      }
    }

    // 7. Continuous curl advection when already displaced / energized (keeps plumes flowing smoothly!)
    if (energy > 0.04) {
      vec3 wakeCurl = curlNoise(pos * 3.1 + vec3(uTime * 0.42, -uTime * 0.28, phase * 1.7));
      acc += wakeCurl * energy * 3.2 * (0.4 + 0.6 * seed);
    }

    // Integrate velocity with smooth frame-rate-independent damping
    vel += acc * dt;
    float dampBase = layer >= 1.5 ? 0.94 : mix(0.895, 0.928, clamp(energy * 1.2, 0.0, 1.0));
    float damping = pow(dampBase, dt * 60.0);
    vel *= damping;

    // Soft speed limit to keep motion silky & cinematic (never chaotic explosions)
    float spd = length(vel);
    float maxSpd = 2.6;
    if (spd > maxSpd) {
      vel *= maxSpd / spd;
    }

    phase = fract(phase + dt * (0.2 + energy * 0.8));
    gl_FragColor = vec4(vel, phase);
  }
`;

// Position + Energy FBO shader
export const POS_SIM_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uPosTex;
  uniform sampler2D uVelTex;
  uniform sampler2D uRestTex;
  uniform sampler2D uAttrTex;
  uniform sampler2D uNormTex;

  uniform float uTime;
  uniform float uDt;
  uniform vec3 uMousePos;
  uniform vec3 uMouseVel;
  uniform float uMouseActive;
  uniform float uBurstPower;
  uniform vec3 uBurstPos;
  uniform float uIntro;

  varying vec2 vUv;

  void main() {
    vec4 posData  = texture2D(uPosTex, vUv);
    vec4 velData  = texture2D(uVelTex, vUv);
    vec4 restData = texture2D(uRestTex, vUv);
    vec4 attrData = texture2D(uAttrTex, vUv);
    vec4 normData = texture2D(uNormTex, vUv);

    vec3 pos = posData.xyz;
    float energy = posData.w;
    vec3 vel = velData.xyz;
    vec3 rest = restData.xyz;
    float layer = restData.w;
    float rimW = attrData.z;
    float seed = attrData.w;
    float faceMask = normData.w;

    float dt = clamp(uDt, 0.004, 0.032);
    pos += vel * dt;

    // Compute Igloo.inc-style luminous energy from displacement, velocity, cursor, wave & burst
    float disp = length(pos - rest);
    float spd = length(vel);
    float targetEnergy = clamp(disp * 4.2 + spd * 1.15, 0.0, 1.0);

    // Subtle energy flash during cursor sweep
    if (uMouseActive > 0.01) {
      float mDist = length(pos.xy - uMousePos.xy);
      float mFlash = exp(-pow(mDist / 0.17, 2.0)) * uMouseActive * (0.45 + length(uMouseVel.xy) * 2.2);
      targetEnergy = max(targetEnergy, clamp(mFlash, 0.0, 1.0));
    }

    // Subtle flash during autonomous idle wave (highlights edges smoothly like silver rim shimmer)
    float waveT = fract(uTime / 4.6);
    float wavePos = mix(-0.92, 0.92, waveT);
    float waveCoord = rest.x * 0.78 + rest.y * 0.62;
    float waveBand = exp(-pow((waveCoord - wavePos) / 0.13, 2.0)) * sin(waveT * 3.14159265);
    float rimWaveBoost = waveBand * (0.28 + 0.55 * rimW + 0.25 * (1.0 - faceMask)) * smoothstep(0.2, 0.9, uIntro);
    targetEnergy = max(targetEnergy, rimWaveBoost * 0.65);

    // Burst flash
    if (uBurstPower > 0.01) {
      float bDist = length(pos.xy - uBurstPos.xy);
      float bFlash = exp(-pow(bDist / 0.30, 2.0)) * uBurstPower;
      targetEnergy = max(targetEnergy, bFlash);
    }

    // Intro coalescing shimmer
    if (uIntro < 0.98) {
      float introWave = (1.0 - uIntro) * (0.55 + 0.45 * sin(rest.y * 8.0 - uTime * 3.5 + seed * 4.0));
      targetEnergy = max(targetEnergy, introWave * 0.75);
    }

    // Fast attack, graceful silver-cooling decay
    float rate = targetEnergy > energy ? 14.0 : 2.9;
    energy = mix(energy, targetEnergy, clamp(dt * rate, 0.0, 1.0));

    // Gently keep ambient dust bounded near silhouette
    if (layer >= 1.5 && length(pos - rest) > 0.38) {
      pos = mix(pos, rest, dt * 1.5);
    }

    gl_FragColor = vec4(pos, energy);
  }
`;
