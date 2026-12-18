// 桜ヶ丘駅 · 04b6 C3 light pass / authored against sakura-ag-master-1217 Stage B.
// Keep the floating plinth, orbit, weather controls, signals and both public hooks intact.
(function () {
  'use strict';
  const T = window.THREE;
  const H = window.SAKURA_STAGE_B_HOOKS;
  if (!T || !H || !H.scene || !H.renderer) return;

  const {
    scene, renderer, camera, skyDome, sunMesh, moonMesh,
    cloudMeshes, puddleMeshes, wetGroundMeshes,
    vehicleLights, trainLights, lampLights,
    atmosphereTimePresets, atmosphereCurrent
  } = H;

  function smoothstep(e0, e1, x) {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }

  // ---------------------------------------------------------------------------
  // 1. Filmic Tone Mapping & Balanced Light-Shinkai Atmosphere Presets
  // ---------------------------------------------------------------------------
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  // C3: absolute gains. Time-specific key/ambient/interior settings are in the presets below.
  // Keep the solar sprite alpha-composited: additive white on a bright sky clips even at low gain.
  const lightPass = {
    discSize: 17.5, discRadiusPx: 58, coreLift: 0.73,  // on the 256px texture, not scene units
    sunsetScatter: new T.Vector4(19, 135, 0.17, 0.23), // broad/core exponent, broad/core peak
    rainWarmth: 0.46,                  // shared by clouds, horizon rift + wet pavement
    streetGain: 0.82, lanternHalo: 0.31, lanternStar: 0.055,
    poolRadius: 0.72, poolGain: 0.58, poolCeiling: 0.48,
    windowSpill: 0.68, vendingSpill: 0.34,
    carBeam: 0.077, carWash: 0.135, trainBeam: 0.072
  };

  if (atmosphereTimePresets && atmosphereTimePresets.day) {
    Object.assign(atmosphereTimePresets.day, {
      sky: [0xd8ecff, 0x5caee8, 0x1d5ec2],
      cloudColor: 0xf4f6fa,
      fogColor: 0xd4e8fa,
      hemiSky: 0xd6ebff,
      hemiGround: 0xb8a391,
      hemiIntensity: 0.36,
      sunColor: 0xfff3de,
      sunIntensity: 0.88,
      sunPosition: [-18, 28, -24],
      fillColor: 0xffe6cc,
      fillIntensity: 0.16,
      lampGlow: 0.04,
      lampLight: 0.0,
      interior: [0.30, 0.28],
      sunGlow: 0.90
    });
  }
  if (atmosphereTimePresets && atmosphereTimePresets.sunset) {
    Object.assign(atmosphereTimePresets.sunset, {
      sky: [0xffcda0, 0xd88fa0, 0x3b5286],
      cloudColor: 0xf5baa2,
      fogColor: 0xd8a394,
      hemiSky: 0xffc89e,
      hemiGround: 0x825f64,
      hemiIntensity: 0.33,
      sunColor: 0xffa054,
      sunIntensity: 0.96,
      sunPosition: [-34, 7.2, -22],
      fillColor: 0xc29db8,
      fillIntensity: 0.13,
      lampGlass: 0.40,
      lampCore: 0.56,
      lampGlow: 0.08,
      lampLight: 0.12,
      interior: [0.48, 0.44],
      sunGlow: 0.99
    });
  }
  if (atmosphereTimePresets && atmosphereTimePresets.blueHour) {
    Object.assign(atmosphereTimePresets.blueHour, {
      sky: [0x9b86a8, 0x3f558a, 0x152244],
      cloudColor: 0x62739c,
      fogColor: 0x5c6d8e,
      hemiSky: 0x7d96c8,
      hemiGround: 0x263044,
      hemiIntensity: 0.15,
      sunColor: 0xb8d1fa,
      sunIntensity: 0.34,
      sunPosition: [-24, 14, -17],
      fillColor: 0x6a89bd,
      fillIntensity: 0.08,
      lampGlass: 0.88,
      lampCore: 1.12,
      lampGlow: 0.32,
      lampLight: 0.70,
      interior: [0.84, 0.76],
      sunGlow: 0.04,
      moonGlow: 0.94
    });
  }
  if (atmosphereTimePresets && atmosphereTimePresets.dusk) {
    Object.assign(atmosphereTimePresets.dusk, {
      sky: [0x2f3554, 0x14203b, 0x070d1c],
      cloudColor: 0x232e46,
      fogColor: 0x1c273e,
      hemiSky: 0x3b5280,
      hemiGround: 0x111724,
      hemiIntensity: 0.11,
      sunColor: 0xb2ceff,
      sunIntensity: 0.34,
      sunPosition: [-18, 25, -23],
      fillColor: 0x45608c,
      fillIntensity: 0.06,
      lampGlass: 1.03,
      lampCore: 1.32,
      lampGlow: 0.40,
      lampLight: 0.82,
      interior: [0.98, 0.89],
      sunGlow: 0.0,
      moonGlow: 1.0
    });
  }

  // Shape only the four street sources; the platform and ticket hall keep their own circuit.
  const warmLampColor = new T.Color(0xffb45c);
  const porchBaseColor = new T.Color(0xffcb80);
  const sculptedLamps = [];
  const _lampWp = new T.Vector3();
  scene.updateMatrixWorld(true);
  for (const l of lampLights || []) {
    if (l && l.isPointLight) {
      l.getWorldPosition(_lampWp);
      if (l.color) {
        if (_lampWp.z < -4.0) l.color.lerp(porchBaseColor, 0.42);
        else l.color.lerp(warmLampColor, 0.48);
      }
      const isStreetLamp = _lampWp.y > 2.6 && _lampWp.z > 5.0;
      if (isStreetLamp) {
        l.distance = 9.2;
        l.decay = 1.85;
      }
      sculptedLamps.push({ light: l, isStreet: isStreetLamp });
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Option 2: Museum-Grade Pure Floating Architectural Diorama Plinth (+-19m)
  // ---------------------------------------------------------------------------
  const plinthGroup = new T.Group();
  plinthGroup.name = '__sakuraDioramaPlinth';
  scene.add(plinthGroup);

  const woodCanvas = document.createElement('canvas');
  woodCanvas.width = 256;
  woodCanvas.height = 128;
  const wctx = woodCanvas.getContext('2d');
  wctx.fillStyle = '#3c281c';
  wctx.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 128; y += 2) {
    const tone = Math.sin(y * 0.27) * 8 + Math.sin(y * 0.91) * 4;
    const r = Math.max(20, Math.min(92, 58 + tone));
    const g = Math.max(12, Math.min(66, 38 + tone * 0.7));
    const b = Math.max(8, Math.min(48, 26 + tone * 0.5));
    wctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    wctx.fillRect(0, y, 256, 2);
  }
  const woodTex = new T.CanvasTexture(woodCanvas);
  woodTex.wrapS = T.RepeatWrapping;
  woodTex.wrapT = T.RepeatWrapping;
  woodTex.repeat.set(6, 1);
  woodTex.encoding = T.sRGBEncoding;

  const slateMat = new T.MeshStandardMaterial({
    color: 0x313742, roughness: 0.74, metalness: 0.14
  });
  const bronzeMat = new T.MeshStandardMaterial({
    color: 0x7c6142, roughness: 0.40, metalness: 0.62
  });
  const walnutMat = new T.MeshStandardMaterial({
    color: 0xffffff, map: woodTex, roughness: 0.56, metalness: 0.05
  });
  const footMat = new T.MeshStandardMaterial({
    color: 0x1d2129, roughness: 0.88, metalness: 0.08
  });

  const topTrim = new T.Mesh(new T.BoxGeometry(38.72, 0.36, 38.72), slateMat);
  topTrim.position.set(0, -0.14, 0);
  topTrim.receiveShadow = true;
  plinthGroup.add(topTrim);

  const bronzeReveal = new T.Mesh(new T.BoxGeometry(38.36, 0.10, 38.36), bronzeMat);
  bronzeReveal.position.set(0, -0.37, 0);
  plinthGroup.add(bronzeReveal);

  const woodSkirt = new T.Mesh(new T.BoxGeometry(38.12, 1.68, 38.12), walnutMat);
  woodSkirt.position.set(0, -1.26, 0);
  plinthGroup.add(woodSkirt);

  const baseFoot = new T.Mesh(new T.BoxGeometry(36.9, 0.42, 36.9), footMat);
  baseFoot.position.set(0, -2.31, 0);
  plinthGroup.add(baseFoot);

  // ---------------------------------------------------------------------------
  // 3. Light-Shinkai Natural Volumetric Cloud Sky Dome & Serene Lower Horizon
  // ---------------------------------------------------------------------------
  const sunLightRef = (() => {
    let found = null;
    scene.traverse((o) => { if (!found && o.isDirectionalLight && o.castShadow) found = o; });
    return found;
  })();

  // The rift stays on the sunset bearing at night, not the high lunar key direction.
  const sunsetAnchor = atmosphereTimePresets.sunset.sunPosition;
  const afterglowAxis = { value: new T.Vector2(sunsetAnchor[0], sunsetAnchor[2]).normalize() };
  const skyUniformsStageB = {
    uSunDir: { value: new T.Vector3(-0.6, 0.4, -0.5).normalize() },
    uSunsetW: { value: 0.0 },
    uBlueW: { value: 0.0 },
    uDuskW: { value: 0.0 },
    uRainW: { value: 0.0 },
    uSnowW: { value: 0.0 },
    uClearW: { value: 1.0 }
  };

  if (skyDome && skyDome.material && skyDome.material.uniforms) {
    const oldU = skyDome.material.uniforms;
    const skyMatB = new T.ShaderMaterial({
      uniforms: {
        uHorizon: oldU.uHorizon,
        uMidSky: oldU.uMidSky,
        uZenith: oldU.uZenith,
        uOvercast: oldU.uOvercast,
        uOvercastColor: oldU.uOvercastColor,
        uTime: oldU.uTime,
        uSunDir: skyUniformsStageB.uSunDir,
        uSunsetW: skyUniformsStageB.uSunsetW,
        uScatter: { value: lightPass.sunsetScatter },
        uAfterglowAxis: afterglowAxis,
        uRainWarmth: { value: lightPass.rainWarmth },
        uBlueW: skyUniformsStageB.uBlueW,
        uDuskW: skyUniformsStageB.uDuskW,
        uRainW: skyUniformsStageB.uRainW,
        uSnowW: skyUniformsStageB.uSnowW,
        uClearW: skyUniformsStageB.uClearW
      },
      side: T.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: true,
      vertexShader: `
        varying vec3 vLocalDir;
        void main() {
          vLocalDir = normalize(position);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uHorizon;
        uniform vec3 uMidSky;
        uniform vec3 uZenith;
        uniform vec3 uOvercastColor;
        uniform float uOvercast;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform float uSunsetW;
        uniform vec4 uScatter;
        uniform vec2 uAfterglowAxis;
        uniform float uRainWarmth;
        uniform float uBlueW;
        uniform float uDuskW;
        uniform float uRainW;
        uniform float uSnowW;
        uniform float uClearW;
        varying vec3 vLocalDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.21);
          return fract(p.x * p.y);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float fbm(vec2 p) {
          float s = 0.0, a = 0.52;
          mat2 m = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            s += a * vnoise(p);
            p = m * p * 2.04 + vec2(13.1, 7.7);
            a *= 0.50;
          }
          return s;
        }

        void main() {
          vec3 dir = normalize(vLocalDir);
          float h = clamp((dir.y + 0.20) / 1.12, 0.0, 1.0);
          vec3 sunD = normalize(uSunDir);
          float sunDot = max(dot(dir, sunD), 0.0);
          float lowBand = exp(-max(dir.y + 0.03, 0.0) * 6.8);

          // Base clear sky gradient from Light-Shinkai presets
          vec3 skyCol = mix(uHorizon, uMidSky, smoothstep(0.0, 0.42, h));
          skyCol = mix(skyCol, uZenith, smoothstep(0.38, 1.0, h));

          float dayOnly = max(0.0, 1.0 - uSunsetW - uBlueW - uDuskW);
          float clearDayAir = dayOnly * uClearW;

          // Clear-day natural Rayleigh horizon glow + gentle sun aureole
          skyCol += vec3(0.20, 0.18, 0.14) * pow(sunDot, 7.0) * clearDayAir;
          skyCol = mix(skyCol, vec3(0.84, 0.93, 1.00), lowBand * 0.22 * clearDayAir);

          // Compression into the remaining channel headroom preserves rose/gold gradients.
          float sunsetBloom = pow(sunDot, uScatter.x) * uScatter.z + pow(sunDot, uScatter.y) * uScatter.w;
          skyCol += (1.0 - skyCol) * vec3(1.0, 0.91, 0.32) * sunsetBloom * uSunsetW * (1.0 - uRainW);

          // Rain evening sky: predominantly cool slate-indigo storm sky with RESTRAINED amber/terracotta horizon rift
          float eveningWeight = clamp(uSunsetW * 0.85 + uBlueW * 0.72 + uDuskW * 0.95, 0.0, 1.0);
          float fireWeight = uRainW * eveningWeight;
          vec3 stormUpper = mix(vec3(0.11, 0.15, 0.25), vec3(0.18, 0.20, 0.32), uSunsetW);
          float towardDusk = max(0.0, dot(dir.xz, uAfterglowAxis));
          float lowRift = pow(towardDusk, 7.0) * (1.0 - smoothstep(0.035, 0.32, dir.y));
          vec3 stormRift = mix(vec3(0.76, 0.42, 0.34), vec3(0.92, 0.56, 0.36), uSunsetW);
          float riftMask = min(0.68, lowBand * 0.80) * lowRift * uRainWarmth;
          vec3 stormHorizon = mix(stormUpper, stormRift, riftMask);
          skyCol = mix(skyCol, stormHorizon, fireWeight * 0.76);

          // Daytime rain overcast cool silver-blue tint
          float rainDay = uRainW * dayOnly;
          skyCol = mix(skyCol, mix(vec3(0.62, 0.71, 0.80), vec3(0.38, 0.48, 0.60), smoothstep(0.05, 0.85, h)), rainDay * 0.82);

          // Snow blueHour / dusk rose-lavender winter horizon band
          float winterTwil = uSnowW * clamp(uBlueW + uDuskW, 0.0, 1.0);
          vec3 snowUpper = mix(vec3(0.12, 0.19, 0.34), vec3(0.08, 0.13, 0.25), uDuskW);
          vec3 snowRose = vec3(0.80, 0.62, 0.68);
          vec3 winterSky = mix(snowUpper, snowRose, smoothstep(0.05, 0.78, lowBand) * (0.58 + 0.38 * pow(sunDot, 1.8)));
          skyCol = mix(skyCol, mix(snowUpper, winterSky, smoothstep(-0.05, 0.42, 1.0 - h)), winterTwil * 0.82);

          // Procedural volumetric cumulus + high wispy cirrus
          float elev = max(dir.y, 0.035);
          vec2 uv = dir.xz / (elev + 0.20);
          vec2 drift = vec2(uTime * 0.0075, uTime * 0.0028);
          float c1 = fbm(uv * 1.12 + drift);
          float c2 = fbm(uv * 2.40 - drift * 1.5 + vec2(c1 * 1.35, -c1 * 0.85));
          float wisps = fbm(uv * vec2(0.75, 2.8) + drift * 2.0);

          float coverLow = mix(0.40, 0.25, max(uRainW, uSnowW * 0.75));
          float coverHigh = mix(0.72, 0.56, max(uRainW, uSnowW * 0.6));
          float cloudDensity = smoothstep(coverLow, coverHigh, c1 * 0.62 + c2 * 0.38);
          float cirrus = smoothstep(0.58, 0.90, wisps) * (0.30 + 0.22 * uRainW);
          cloudDensity = clamp(cloudDensity + cirrus, 0.0, 1.0);
          float horizMask = smoothstep(-0.01, 0.22, dir.y);
          cloudDensity *= horizMask;

          float litSide = clamp(0.44 + 0.56 * (c1 - c2 * 0.52) + pow(sunDot, 3.0) * 0.42, 0.0, 1.0);

          // Clear-day warm sunlit puffy cumulus with crisp azure depth
          vec3 dayTop = vec3(1.12, 1.11, 1.08);
          vec3 dayBase = vec3(0.62, 0.76, 0.90);
          vec3 dayCloud = mix(dayBase, dayTop, smoothstep(0.16, 0.86, litSide));

          // Light-Shinkai sunset clouds (delicate sakura-apricot top + pale gold rim + lavender underside)
          vec3 sunTop = vec3(0.97, 0.74, 0.77);
          vec3 sunRim = vec3(0.998, 0.83, 0.61);
          float cloudLight = smoothstep(0.22, 1.00, 0.33 + 0.62 * (c1 - 0.52 * c2) + 0.22 * pow(sunDot, 3.0));
          vec3 sunCloud = mix(vec3(0.48, 0.40, 0.56), mix(sunTop, sunRim, pow(sunDot, 4.2)), cloudLight);

          // Silver-blue overcast with narrow, low, west-facing breaks only.
          float gapMask = 0.72 * smoothstep(0.36, 0.88, 1.0 - c2) * lowRift * uRainWarmth;
          vec3 fireStormDark = mix(vec3(0.11, 0.15, 0.255), vec3(0.30, 0.345, 0.46),
                                   smoothstep(0.07, 0.81, 0.65 * c1 + 0.35 * (1.0 - c2)));
          vec3 fireBlaze = mix(vec3(0.82, 0.44, 0.38), vec3(1.0, 0.62, 0.40), lowBand);
          vec3 rainFireCloud = mix(fireStormDark, fireBlaze, gapMask);
          vec3 rainDayCloud = mix(vec3(0.44, 0.50, 0.58), vec3(0.74, 0.80, 0.86), litSide * 0.75);

          vec3 nightCloud = mix(vec3(0.14, 0.19, 0.31), vec3(0.32, 0.37, 0.52), litSide * 0.65);
          vec3 snowCloud = mix(vec3(0.21, 0.27, 0.42), vec3(0.82, 0.66, 0.72), clamp(lowBand * 0.65 + litSide * 0.25, 0.0, 1.0));

          vec3 cloudCol = dayCloud * dayOnly
                        + sunCloud * uSunsetW
                        + nightCloud * (uBlueW * 0.8 + uDuskW);
          if (uRainW > 0.01) {
            vec3 rCloud = mix(rainDayCloud, rainFireCloud, eveningWeight);
            cloudCol = mix(cloudCol, rCloud, uRainW);
          }
          if (uSnowW > 0.01) {
            vec3 sCloud = mix(rainDayCloud, snowCloud, clamp(uBlueW + uDuskW + uSunsetW * 0.6, 0.0, 1.0));
            cloudCol = mix(cloudCol, sCloud, uSnowW);
          }

          skyCol = mix(skyCol, cloudCol, cloudDensity * mix(0.68, 0.88, max(uRainW, uSnowW * 0.7)));

          // Serene below-horizon atmospheric abyss for Option 2 floating plinth
          float belowHorizon = smoothstep(0.02, -0.40, dir.y);
          vec3 abyssDay = vec3(0.54, 0.70, 0.86);
          vec3 abyssSunset = vec3(0.18, 0.15, 0.26);
          vec3 abyssNight = vec3(0.06, 0.08, 0.14);
          vec3 abyssCol = abyssDay * dayOnly
                        + abyssSunset * uSunsetW
                        + abyssNight * clamp(uBlueW + uDuskW, 0.0, 1.0);
          if (uRainW > 0.01) {
            vec3 rAbyss = mix(vec3(0.24, 0.30, 0.38), vec3(0.07, 0.08, 0.14), eveningWeight);
            abyssCol = mix(abyssCol, rAbyss, uRainW);
          }
          if (uSnowW > 0.01) {
            abyssCol = mix(abyssCol, vec3(0.06, 0.09, 0.18), uSnowW);
          }
          skyCol = mix(skyCol, abyssCol, belowHorizon * 0.94);

          gl_FragColor = vec4(max(skyCol, vec3(0.0)), 1.0);
        }
      `
    });
    skyDome.material = skyMatB;
    if (Array.isArray(cloudMeshes)) cloudMeshes.push(skyDome);
  }

  // ---------------------------------------------------------------------------
  // 4. Silver crescent (existing ~132m orbit) and soft-limbed solar disc (r=148m)
  // ---------------------------------------------------------------------------
  if (moonMesh && moonMesh.material && moonMesh.material.uniforms) {
    const oldMoonU = moonMesh.material.uniforms;
    const moonMatB = new T.ShaderMaterial({
      uniforms: {
        uOpacity: oldMoonU.uOpacity,
        uPhaseAngle: oldMoonU.uPhaseAngle,
        uRainDim: { value: 0.0 }
      },
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      vertexShader: `
        varying vec2 xy;
        void main() {
          xy = 2.0 * uv - 1.0;
          vec4 p = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          p.xy += position.xy * vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
          gl_Position = projectionMatrix * p;
        }
      `,
      fragmentShader: `
        varying vec2 xy;
        uniform float uOpacity;
        uniform float uPhaseAngle;
        uniform float uRainDim;
        void main() {
          float ang = -0.44;
          mat2 rot = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
          vec2 p = (rot * xy) / 0.285;
          float r = length(p);

          float outer = 1.0 - smoothstep(0.955, 1.025, r);
          vec2 cutOffset = vec2(-0.36, 0.10);
          float inner = 1.0 - smoothstep(0.845, 0.915, length(p - cutOffset));
          float crescent = clamp(outer * (1.0 - inner), 0.0, 1.0);

          vec2 offset = p - vec2(0.32, -0.08);
          float halo = 0.17 * exp(-dot(offset, offset) * 0.73) * (1.0 - smoothstep(1.75, 3.2, r));
          float vis = uOpacity * (1.0 - 0.72 * uRainDim);
          float a = clamp((crescent + halo * (1.0 - crescent)) * vis, 0.0, 1.0);
          if (a < 0.004) discard;
          vec3 silver = mix(vec3(1.0, 0.994, 0.97), vec3(0.87, 0.94, 1.0), smoothstep(0.75, 1.01, r));
          vec3 col = mix(vec3(0.69, 0.83, 1.0), silver, crescent);
          gl_FragColor = vec4(col, a);
        }
      `
    });
    moonMesh.material = moonMatB;
    moonMesh.scale.set(22.5, 22.5, 1);
    moonMesh.renderOrder = -1;
    skyUniformsStageB.uMoonMat = moonMatB;
  }

  if (sunMesh && sunMesh.material) {
    const sunCanvas = document.createElement('canvas');
    sunCanvas.width = 256;
    sunCanvas.height = 256;
    const ctx = sunCanvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    const r = lightPass.discRadiusPx;
    const bloom = ctx.createRadialGradient(128, 128, r - 1, 128, 128, 124);
    bloom.addColorStop(0.00, 'rgba(255,213,122,0.28)');
    bloom.addColorStop(0.12, 'rgba(255,200,102,0.135)');
    bloom.addColorStop(0.40, 'rgba(255,167,90,0.035)');
    bloom.addColorStop(1.00, 'rgba(255,151,78,0.00)');
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, 256, 256);
    const disc = ctx.createRadialGradient(128, 128, 0, 128, 128, r);
    disc.addColorStop(0.00, 'rgba(255,246,188,1.0)');
    disc.addColorStop(0.77, 'rgba(255,238,164,1.0)');
    disc.addColorStop(0.93, 'rgba(255,224,139,0.99)');
    disc.addColorStop(1.00, 'rgba(255,202,116,0.0)');
    ctx.fillStyle = disc;
    ctx.fillRect(0, 0, 256, 256);
    const sunTexB = new T.CanvasTexture(sunCanvas);
    sunTexB.encoding = T.sRGBEncoding;
    sunTexB.needsUpdate = true;
    sunMesh.material.map = sunTexB;
    sunMesh.material.blending = T.NormalBlending;
    sunMesh.material.fog = false;
    sunMesh.material.toneMapped = false;
    sunMesh.material.needsUpdate = true;
    sunMesh.scale.set(lightPass.discSize, lightPass.discSize, 1);
    sunMesh.renderOrder = -1;
  }

  // ---------------------------------------------------------------------------
  // 5. Daytime Soft Light Inside the Diorama (PMREM + Bounce + Volumetric Sunbeams)
  // ---------------------------------------------------------------------------
  let envMapDay = null;
  let envMapSunset = null;
  let envMapNight = null;
  try {
    if (typeof T.PMREMGenerator === 'function') {
      const pmrem = new T.PMREMGenerator(renderer);
      const buildEnv = (topHex, horHex, botHex) => {
        const es = new T.Scene();
        const sg = new T.SphereGeometry(12, 24, 16);
        const pos = sg.attributes.position;
        const cols = new Float32Array(pos.count * 3);
        const cTop = new T.Color(topHex);
        const cHor = new T.Color(horHex);
        const cBot = new T.Color(botHex);
        const tmp = new T.Color();
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i) / 12;
          if (y >= 0) tmp.copy(cHor).lerp(cTop, Math.pow(y, 0.72));
          else tmp.copy(cHor).lerp(cBot, Math.pow(-y, 0.75));
          cols[i * 3] = tmp.r;
          cols[i * 3 + 1] = tmp.g;
          cols[i * 3 + 2] = tmp.b;
        }
        sg.setAttribute('color', new T.BufferAttribute(cols, 3));
        const em = new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false });
        es.add(new T.Mesh(sg, em));
        const rt = pmrem.fromScene(es, 0.04);
        sg.dispose();
        em.dispose();
        return rt.texture;
      };
      envMapDay = buildEnv(0x6fb3ee, 0xfaebd6, 0xa89684);
      envMapSunset = buildEnv(0x4c5a8a, 0xf2b586, 0x6b4e5a);
      envMapNight = buildEnv(0x162952, 0x263558, 0x0b0f1a);
      pmrem.dispose();
      scene.environment = envMapDay;

      // Apply restrained envMapIntensity across standard diorama surfaces so soft bounce lifts shadows naturally
      const seenMats = new Set();
      scene.traverse((o) => {
        if (o.isMesh && o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (m && m.isMeshStandardMaterial && !seenMats.has(m)) {
              seenMats.add(m);
              if (m.envMapIntensity === undefined || m.envMapIntensity === 1) {
                m.envMapIntensity = m.metalness > 0.35 ? 0.55 : 0.32;
              }
            }
          }
        }
      });
    }
  } catch (_) {}

  // Warm sunlit brick-plaza bounce light + sakura shadow-fill rim light
  const plazaWarmBounce = new T.PointLight(0xffe8cf, 0.0, 30, 1.50);
  plazaWarmBounce.position.set(1.5, 2.3, 5.5);
  scene.add(plazaWarmBounce);

  const sakuraSoftRim = new T.DirectionalLight(0xfff1dc, 0.0);
  sakuraSoftRim.position.set(18, 13, 21);
  scene.add(sakuraSoftRim);

  // Silvery-blue celestial moonlight rim along visible moon bearing (-56, 30, -118)
  const moonRimLight = new T.DirectionalLight(0xa8c8ff, 0.0);
  moonRimLight.position.set(-56, 30, -118);
  scene.add(moonRimLight);

  // 3 broad, low, softly feathered volumetric daytime light washes hugging the diorama air (never tall pillars in sky)
  const daySunbeamGroup = new T.Group();
  daySunbeamGroup.name = '__daySunbeams';
  scene.add(daySunbeamGroup);

  const sunbeamSpecs = [
    [-4.5, 4.2, 2.0, 2.2, 5.8, 11.0, 0.85],
    [1.5, 4.5, 2.5, 2.5, 6.2, 11.5, 1.0],
    [7.2, 4.0, 1.5, 2.1, 5.4, 10.5, 0.78]
  ];
  const sunbeamItems = [];
  for (const [bx, by, bz, rTop, rBot, len, weight] of sunbeamSpecs) {
    const geo = new T.CylinderGeometry(rTop, rBot, len, 20, 1, true);
    const mat = new T.ShaderMaterial({
      uniforms: {
        uColor: { value: new T.Color(0xfff1d4) },
        uOpacity: { value: 0.0 }
      },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      toneMapped: false,
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPosition.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          if (uOpacity < 0.002) discard;
          vec3 V = normalize(vViewPos);
          float edge = pow(abs(dot(normalize(vNormalV), V)), 1.85);
          float vert = smoothstep(0.0, 0.34, vUv.y) * smoothstep(1.0, 0.62, vUv.y);
          float a = edge * vert * uOpacity;
          if (a < 0.002) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `
    });
    const shaft = new T.Mesh(geo, mat);
    shaft.position.set(bx, by, bz);
    shaft.renderOrder = 4;
    shaft.visible = false;
    daySunbeamGroup.add(shaft);
    sunbeamItems.push({ shaft, mat, weight });
  }

  // ---------------------------------------------------------------------------
  // 6. Night Contrast: Lantern Cores, Window/Vending Spill & All-Weather Reflections
  // ---------------------------------------------------------------------------
  if (Array.isArray(puddleMeshes)) {
    for (const pm of puddleMeshes) {
      if (pm) {
        pm.visible = false;
        if (pm.material) pm.material.visible = false;
      }
    }
  }

  function makeRadialFlareTex(inner, mid, starStrength) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 128;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 128, 128);
    const g = ctx.createRadialGradient(64, 64, 1, 64, 64, 62);
    g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.18, inner);
    g.addColorStop(0.50, mid);
    g.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    if (starStrength > 0) {
      ctx.save();
      ctx.translate(64, 64);
      for (const rot of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
        ctx.save();
        ctx.rotate(rot);
        const w = rot === 0 || rot === Math.PI / 2 ? 58 : 34;
        const sg = ctx.createLinearGradient(-w, 0, w, 0);
        sg.addColorStop(0.0, 'rgba(255,255,255,0)');
        sg.addColorStop(0.5, `rgba(255,248,224,${starStrength})`);
        sg.addColorStop(1.0, 'rgba(255,255,255,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(-w, -1.6, w * 2, 3.2);
        ctx.restore();
      }
      ctx.restore();
    }
    const tx = new T.CanvasTexture(c);
    tx.needsUpdate = true;
    return tx;
  }

  const lanternCoreTex = makeRadialFlareTex('rgba(255,228,178,0.64)', 'rgba(255,190,112,0.15)', lightPass.lanternStar);
  const headStarTex = makeRadialFlareTex('rgba(255,240,198,0.75)', 'rgba(255,201,133,0.21)', 0.14);
  const tailGlowTex = makeRadialFlareTex('rgba(255,60,55,0.85)', 'rgba(220,20,25,0.28)', 0.25);

  const staticLampCoords = [
    [-2.27, 3.13, -0.29, 0.95],  // Station porch left
    [0.77, 3.13, -0.29, 0.95],   // Station porch right
    [-6.8, 3.41, 8.4, 1.45],     // Plaza SW streetlamp
    [7.8, 3.41, 8.4, 1.45],      // Plaza SE streetlamp
    [7.8, 3.41, 17.3, 1.45],     // South sidewalk East streetlamp
    [-7.8, 3.41, 17.3, 1.45]     // South sidewalk West streetlamp
  ];

  // A small second halo, on top of the original lampGlow sprite.
  const streetLanternHalos = [];
  for (let i = 2; i < 6; i++) {
    const [lx, ly, lz] = staticLampCoords[i];
    const hMat = new T.SpriteMaterial({
      map: lanternCoreTex, color: 0xffd28c, transparent: true, opacity: 0.0,
      blending: T.AdditiveBlending, depthWrite: false, toneMapped: false
    });
    const sp = new T.Sprite(hMat);
    sp.position.set(lx, ly, lz);
    sp.scale.set(0.92, 0.92, 1);
    sp.renderOrder = 6;
    sp.visible = false;
    scene.add(sp);
    streetLanternHalos.push({ sp, mat: hMat });
  }

  // Station warm exterior window-spill & vending-machine spill point lights
  const winSpillL = new T.PointLight(0xffba68, 0.0, 9.5, 1.6);
  winSpillL.position.set(-4.2, 2.1, -1.6);
  scene.add(winSpillL);

  const winSpillR = new T.PointLight(0xffba68, 0.0, 9.5, 1.6);
  winSpillR.position.set(2.8, 2.1, -1.6);
  scene.add(winSpillR);

  const vendingSpill = new T.PointLight(0xffdca8, 0.0, 6.5, 1.7);
  vendingSpill.position.set(4.7, 1.8, -0.5);
  scene.add(vendingSpill);

  // 12 dynamic ground-reflection emitters + 8 flush warm illumination pools in wetMatB
  const MAX_REFL = 12;
  const reflPosArr = Array.from({ length: MAX_REFL }, () => new T.Vector4(0, 4, 0, 0));
  const reflColArr = Array.from({ length: MAX_REFL }, () => new T.Vector4(1, 0.7, 0.35, 0));

  // Flush warm ground pool coordinates (x, z, sigma, maxR) — 6 lamps + station facade + vending
  const lampPoolUniforms = [
    new T.Vector4(-2.27, -0.29, 2.4, 5.2),
    new T.Vector4(0.77, -0.29, 2.4, 5.2),
    new T.Vector4(-6.8, 8.4, 3.1, 6.8),
    new T.Vector4(7.8, 8.4, 3.1, 6.8),
    new T.Vector4(7.8, 17.3, 3.0, 6.5),
    new T.Vector4(-7.8, 17.3, 3.0, 6.5),
    new T.Vector4(-0.8, 0.2, 3.2, 6.4),   // Station entrance & window warm wash
    new T.Vector4(4.7, -0.4, 2.0, 4.4)    // Vending warm wash
  ];
  for (const pool of lampPoolUniforms) {
    pool.z *= lightPass.poolRadius;
    pool.w *= lightPass.poolRadius;
  }
  const signalColorRefs = [];
  scene.traverse((o) => {
    if (o.isGroup && o.name === 'wp_intersection') {
      o.traverse((c) => {
        if (c.isMesh && c.material && c.material.isMeshBasicMaterial && !c.material.transparent && signalColorRefs.length < 16) {
          if (c.position && c.position.y > 3.2 && c.position.y < 3.8) {
            signalColorRefs.push({ group: o, mat: c.material, pos: new T.Vector3() });
          }
        }
      });
    }
  });
  const poleSignalMap = new Map();
  for (const s of signalColorRefs) {
    if (!poleSignalMap.has(s.group)) poleSignalMap.set(s.group, []);
    poleSignalMap.get(s.group).push(s.mat);
  }
  const activeSignalPoles = [];
  for (const [grp, mats] of poleSignalMap.entries()) {
    activeSignalPoles.push({ grp, mats: mats.slice(0, 6), world: new T.Vector3() });
  }

  let wetMatRef = null;
  if (Array.isArray(wetGroundMeshes) && wetGroundMeshes.length > 0 && wetGroundMeshes[0].material) {
    const oldWet = wetGroundMeshes[0].material;
    const oldU = oldWet.uniforms;
    const wetMatB = new T.ShaderMaterial({
      uniforms: {
        uWetness: oldU.uWetness,
        uNight: oldU.uNight,
        uTime: oldU.uTime,
        uRainDirect: { value: 0.0 },
        uDryNightRefl: { value: 0.0 },
        uNightPoolGain: { value: 0.0 },
        uSnowCover: { value: 0.0 },
        uSkyHorizon: (skyDome && skyDome.material) ? skyDome.material.uniforms.uHorizon : { value: new T.Color(0x485870) },
        uFireGlow: { value: new T.Color(0xb85842) },
        uAfterglowAxis: afterglowAxis,
        uFireStrength: { value: 0.0 },
        uLampStrength: { value: 1.0 },
        uLampPools: { value: lampPoolUniforms },
        uReflPos: { value: reflPosArr },
        uReflCol: { value: reflColArr }
      },
      transparent: true,
      depthWrite: false,
      blending: T.NormalBlending,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      toneMapped: true,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        float reach(vec2 p, vec2 size) {
          vec2 edge = abs(p) - size;
          return max(edge.x, edge.y);
        }
        float exposureAt(vec2 p) {
          float edge = min(reach(p + vec2(2.2, 4.2), vec2(6.08, 3.4)),
                           reach(p + vec2(0.75, 3.71), vec2(2.42, 3.94)));
          edge = min(edge, reach(p + vec2(3.2, 9.45), vec2(9.8, 1.67)));
          edge = min(edge, reach(p + vec2(13.8, -2.4), vec2(2.42, 1.48)));
          return smoothstep(-0.24, 0.21, edge);
        }
        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 27.31);
          return fract(p.x * p.y);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        uniform float uWetness;
        uniform float uNight;
        uniform float uTime;
        uniform float uRainDirect;
        uniform float uDryNightRefl;
        uniform float uNightPoolGain;
        uniform float uSnowCover;
        uniform vec3 uSkyHorizon;
        uniform vec3 uFireGlow;
        uniform vec2 uAfterglowAxis;
        uniform float uFireStrength;
        uniform float uLampStrength;
        uniform vec4 uLampPools[8];
        uniform vec4 uReflPos[12];
        uniform vec4 uReflCol[12];
        varying vec3 vWorldPos;

        void main() {
          float exposure = exposureAt(vWorldPos.xz);
          float snowSuppress = 1.0 - smoothstep(0.06, 0.42, uSnowCover);
          float effWet = max(uWetness, uRainDirect * 0.84);
          float activeSurface = max(effWet, uDryNightRefl);
          if (activeSurface < 0.025 || exposure < 0.001 || snowSuppress < 0.01) discard;

          float isRoad = step(vWorldPos.y, 0.31);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float ndotv = clamp(V.y, 0.0, 1.0);
          float fresnel = pow(1.0 - ndotv, 2.35);

          float grain = vnoise(vWorldPos.xz * 2.4) * 0.55 + vnoise(vWorldPos.xz * 6.8) * 0.45;
          float puddleThickness = smoothstep(0.28, 0.72, vnoise(vWorldPos.xz * 0.32) * 0.65 + vnoise(vWorldPos.xz * 0.95 + 4.1) * 0.35);
          float wetFactor = smoothstep(0.03, 0.38, effWet);

          float ripple = sin(vWorldPos.x * 5.2 + uTime * 3.1) * cos(vWorldPos.z * 5.2 - uTime * 2.6) * 0.035 * wetFactor;

          // Sky + restrained storm cloud sheen
          float rift = pow(max(0.0, dot(-V.xz, uAfterglowAxis)), 7.0);
          float reflectedWarmth = uFireStrength * 0.58 * mix(1.0, rift, uRainDirect);
          vec3 skyRefl = mix(uSkyHorizon, uFireGlow, reflectedWarmth);
          float skyFilmWeight = mix(0.24, 0.45 + 0.55 * puddleThickness, wetFactor);
          vec3 reflCol = skyRefl * (0.20 + 0.76 * fresnel) * skyFilmWeight;

          vec2 camDirXZ = normalize(vWorldPos.xz - cameraPosition.xz + vec2(1e-4));
          vec2 camRight = vec2(-camDirXZ.y, camDirXZ.x);

          // In dry night, reflections widen slightly & stay softer matte-satin; in rain, tighten into crisp mirror streaks
          float dryBlur = mix(1.62, 1.0, wetFactor);
          float streakGain = mix(0.32 * uDryNightRefl, 1.0, wetFactor);

          vec3 specStreaks = vec3(0.0);
          for (int i = 0; i < 12; i++) {
            vec4 lp = uReflPos[i];
            vec4 lc = uReflCol[i];
            if (lc.a <= 0.001) continue;
            vec2 deltaXZ = vWorldPos.xz - lp.xy;
            float along = dot(deltaXZ, camDirXZ);
            float across = dot(deltaXZ, camRight) + ripple * (1.0 + 0.8 * grain);
            float alongFactor = exp(-pow((along + 2.0) / (3.8 * lp.w * dryBlur), 2.0));
            float widthFactor = exp(-pow(across / ((0.46 + 0.32 * puddleThickness + 0.11 * abs(along)) * dryBlur), 2.0));
            float shimmer = mix(0.86 + 0.14 * grain, 0.68 + 0.32 * sin(vWorldPos.z * 7.5 + vWorldPos.x * 4.2 + grain * 6.0 + uTime * 1.4), wetFactor);
            specStreaks += lc.rgb * lc.a * alongFactor * widthFactor * shimmer * streakGain;
          }

          // Sculpted flush warm streetlamp & station spill ground light pools (both dry & wet nights!)
          vec3 lampPools = vec3(0.0);
          if (uNightPoolGain > 0.01) {
            for (int j = 0; j < 8; j++) {
              vec4 pool = uLampPools[j];
              float dist = length(vWorldPos.xz - pool.xy);
              if (dist > pool.w) continue;
              float radial = exp(-(dist * dist) / (pool.z * pool.z)) * (1.0 - smoothstep(0.0, pool.w, dist));
              float texMod = 0.86 + 0.14 * grain;
              vec3 poolTone = (j >= 6) ? vec3(1.0, 0.78, 0.48) : vec3(1.0, 0.73, 0.44);
              float weight = (j >= 6) ? 0.24 : 0.44;
              lampPools += poolTone * radial * texMod * uNightPoolGain * weight;
            }
          }

          // Stone paver joints modulate reflections cleanly on the brick plaza
          vec2 wetGrid = vWorldPos.xz * vec2(1.48, 2.40);
          wetGrid.x += 0.5 * mod(floor(wetGrid.y), 2.0);
          vec2 tileGrid = abs(fract(wetGrid) - 0.5);
          float jointMask = 1.0 - smoothstep(0.43, 0.49, max(tileGrid.x, tileGrid.y)) * (1.0 - isRoad) * 0.72;

          // In dry night, keep base film ultra-subtle so dark pavement holds deep contrast while warm lamp pools & satin reflections shine
          vec3 outCol = (reflCol * mix(0.08, 1.0, wetFactor) + specStreaks * (0.58 + 0.52 * fresnel) + lampPools) * jointMask;
          float roadMult = mix(0.86, 1.18, isRoad);
          float dryBaseAlpha = uDryNightRefl * (0.014 + 0.048 * fresnel) + length(lampPools) * 0.46;
          float wetBaseAlpha = effWet * (0.12 + 0.36 * fresnel + 0.24 * puddleThickness) * roadMult;
          float alpha = snowSuppress * exposure * clamp(mix(dryBaseAlpha, wetBaseAlpha, wetFactor) + length(specStreaks) * 0.24, 0.0, 0.76);
          if (alpha < 0.006) discard;
          gl_FragColor = vec4(outCol, alpha);
        }
      `
    });
    wetMatRef = wetMatB;
    for (const m of wetGroundMeshes) {
      m.material = wetMatB;
    }
  }

  // ---------------------------------------------------------------------------
  // 7. Cinema Headlamps, Taillights, Volumetric Cones & Signal Halo Tightening
  // ---------------------------------------------------------------------------
  function createVolumetricBeamMat(hexColor, clipPlanes) {
    return new T.ShaderMaterial({
      uniforms: {
        uColor: { value: new T.Color(hexColor) },
        uOpacity: { value: 0.0 }
      },
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      side: T.DoubleSide,
      clippingPlanes: clipPlanes || null,
      clipping: Boolean(clipPlanes),
      toneMapped: false,
      vertexShader: `
        #include <clipping_planes_pars_vertex>
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPosition.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mvPosition;
          #include <clipping_planes_vertex>
        }
      `,
      fragmentShader: `
        #include <clipping_planes_pars_fragment>
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          #include <clipping_planes_fragment>
          if (uOpacity < 0.004) discard;
          vec3 V = normalize(vViewPos);
          float edge = pow(abs(dot(normalize(vNormalV), V)), 1.55);
          float along = smoothstep(0.0, 0.72, vUv.y) * (1.0 - smoothstep(0.88, 1.0, vUv.y));
          float a = edge * along * uOpacity;
          if (a < 0.003) discard;
          gl_FragColor = vec4(uColor, a);
        }
      `
    });
  }

  const carFlareItems = [];
  const trainFlareItems = [];
  const movingCarHeadActors = [];

  // The vehicle does not need to be entirely off the plinth for its headlamp to have left.
  // Clip road light only, not the bodies. The train keeps its original -19/+18.95 planes.
  const roadClip = [
    new T.Plane(new T.Vector3(1, 0, 0), 19), new T.Plane(new T.Vector3(-1, 0, 0), 19),
    new T.Plane(new T.Vector3(0, 0, 1), 19), new T.Plane(new T.Vector3(0, 0, -1), 19)
  ];
  const lensWorld = new T.Vector3();
  function lensVisibility(owner, planes) {
    if (!owner.parent.visible || !owner.lens || !owner.lens.visible) return 0;
    if (!planes || planes.length === 0) return 1;
    owner.lens.getWorldPosition(lensWorld);
    let distance = Infinity;
    for (const plane of planes) distance = Math.min(distance, plane.distanceToPoint(lensWorld));
    return smoothstep(0, 0.36, distance);
  }
  for (const a of vehicleLights || []) {
    if (!a || !a.parent) continue;
    if (a.vehicle === 'train') {
      const clip = a.material && a.material.clippingPlanes ? a.material.clippingPlanes : null;
      const pos = a.lens ? a.lens.position : new T.Vector3(a.side * 0.75, 1.35, 0.19);
      const flareMat = new T.SpriteMaterial({
        map: headStarTex, color: 0xffdf9e, transparent: true, opacity: 0,
        blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, clippingPlanes: clip
      });
      const flare = new T.Sprite(flareMat);
      flare.position.set(pos.x, pos.y, pos.z + 0.068);
      flare.scale.set(0.82, 0.82, 1);
      flare.renderOrder = 5;
      flare.visible = false;
      a.parent.add(flare);

      const beamGeo = new T.CylinderGeometry(0.11, 1.18, 6.8, 18, 1, true);
      beamGeo.rotateX(-Math.PI / 2);
      const beamMat = createVolumetricBeamMat(0xffd792, clip);
      const beamCone = new T.Mesh(beamGeo, beamMat);
      beamCone.position.set(pos.x, pos.y - 0.18, pos.z + 3.45);
      beamCone.rotation.x = 0.055;
      beamCone.renderOrder = 4;
      beamCone.visible = false;
      a.parent.add(beamCone);

      trainFlareItems.push({ owner: a, flare, flareMat, beamCone, beamMat });
    } else if (a.kind === 'head') {
      const x = a.side * 0.515, y = 0.539, z = -1.362;
      const flareMat = new T.SpriteMaterial({
        map: headStarTex, color: 0xffe4ad, transparent: true, opacity: 0,
        blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, clippingPlanes: roadClip
      });
      const flare = new T.Sprite(flareMat);
      flare.position.set(x, y, z);
      flare.scale.set(0.60, 0.60, 1);
      flare.renderOrder = 5;
      flare.visible = false;
      a.parent.add(flare);

      const beamGeo = new T.CylinderGeometry(0.075, 0.76, 4.4, 16, 1, true);
      beamGeo.rotateX(Math.PI / 2);
      const beamMat = createVolumetricBeamMat(0xffdda2, roadClip);
      if (a.beam) {
        a.beam.material.clippingPlanes = roadClip;
        a.beam.material.needsUpdate = true;
      }
      const beamCone = new T.Mesh(beamGeo, beamMat);
      beamCone.position.set(x, y - 0.11, z - 2.22);
      beamCone.rotation.x = -0.05;
      beamCone.renderOrder = 4;
      beamCone.visible = false;
      a.parent.add(beamCone);

      carFlareItems.push({ owner: a, kind: 'head', flare, flareMat, beamCone, beamMat });
      if (a.side === -1) movingCarHeadActors.push(a);
    } else if (a.kind === 'tail') {
      const x = a.side * 0.424, y = 0.535, z = 1.375;
      const flareMat = new T.SpriteMaterial({
        map: tailGlowTex, color: 0xff3b2d, transparent: true, opacity: 0,
        blending: T.AdditiveBlending, depthWrite: false, toneMapped: false, clippingPlanes: roadClip
      });
      const flare = new T.Sprite(flareMat);
      flare.position.set(x, y, z);
      flare.scale.set(0.50, 0.50, 1);
      flare.renderOrder = 5;
      flare.visible = false;
      a.parent.add(flare);
      carFlareItems.push({ owner: a, kind: 'tail', flare, flareMat });
    }
  }

  scene.traverse((o) => {
    if (o.isSprite && o.parent && o.parent.name === 'wp_intersection') {
      if (Math.abs(o.scale.x - 0.46) < 0.03) {
        o.scale.set(0.28, 0.28, 1);
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 8. Soft Photographic Bokeh Snowflakes
  // ---------------------------------------------------------------------------
  scene.traverse((o) => {
    if (o.isPoints && o.material && o.material.isPointsMaterial && o.material.map && Math.abs(o.material.size - 0.92) < 0.1) {
      const c = document.createElement('canvas');
      c.width = 128; c.height = 128;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 128, 128);
      const bg = ctx.createRadialGradient(64, 64, 2, 64, 64, 58);
      bg.addColorStop(0.0, 'rgba(255,255,255,0.96)');
      bg.addColorStop(0.28, 'rgba(240,248,255,0.72)');
      bg.addColorStop(0.62, 'rgba(218,234,252,0.22)');
      bg.addColorStop(1.0, 'rgba(200,225,250,0.0)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 128, 128);
      ctx.save();
      ctx.translate(64, 64);
      ctx.strokeStyle = 'rgba(255,255,255,0.42)';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 3);
        ctx.beginPath();
        ctx.moveTo(-24, 0);
        ctx.lineTo(24, 0);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      const softSnowTex = new T.CanvasTexture(c);
      softSnowTex.generateMipmaps = false;
      softSnowTex.minFilter = T.LinearFilter;
      softSnowTex.magFilter = T.LinearFilter;
      softSnowTex.needsUpdate = true;
      o.material.map = softSnowTex;
      o.material.size = 1.08;
      o.material.alphaTest = 0.01;
      o.material.needsUpdate = true;
    }
  });

  // ---------------------------------------------------------------------------
  // 9. Frame-by-Frame Sync Called from animate() & updateAtmosphere()
  // ---------------------------------------------------------------------------
  const _tmpCarPos = new T.Vector3();
  const _tmpCarFwd = new T.Vector3();
  const _tmpQuat = new T.Quaternion();
  const _upVec = new T.Vector3(0, 1, 0);
  const _sunVec = new T.Vector3();
  const solarWhite = new T.Color(0xffffff);
  const _beamTintDay = new T.Color(0xfff1d4);
  const _beamTintSunset = new T.Color(0xffc998);
  const _bounceDay = new T.Color(0xffe8cf);
  const _bounceSunset = new T.Color(0xffc68f);
  const _rimDay = new T.Color(0xfff1dc);
  const _rimSunset = new T.Color(0xffcfa4);
  const _fireColSunset = new T.Color(0xd0805a);
  const _fireColStorm = new T.Color(0xb85842);
  const _winterGlow = new T.Color(0x9a758d);

  window.__sakuraStageBSync = function (delta, elapsed, tCycle, instant) {
    const rain = T.MathUtils.clamp(atmosphereCurrent.rain || 0, 0, 1);
    const snow = T.MathUtils.clamp(atmosphereCurrent.snow || 0, 0, 1);
    const night = T.MathUtils.clamp(atmosphereCurrent.nightness || 0, 0, 1);
    const clear = Math.max(0, 1.0 - rain - snow);

    const duskW = smoothstep(0.52, 0.98, night);
    const blueW = smoothstep(0.14, 0.52, night) * (1.0 - duskW);
    const sunsetW = (1.0 - duskW - blueW) * T.MathUtils.clamp(
      (1.0 - Math.min(1, Math.abs(night - 0.10) * 9.0)) * (atmosphereCurrent.sunGlow > 0.7 ? 1 : 0)
      + (sunLightRef && sunLightRef.position.y < 18 ? 1.0 - duskW - blueW : 0),
      0, 1
    );
    const dayOnly = Math.max(0, 1.0 - sunsetW - blueW - duskW);

    if (sunLightRef) {
      skyUniformsStageB.uSunDir.value.copy(sunLightRef.position).normalize();
      // The material normally inherits the amber key each frame. Keep the disc's centre
      // pale gold, independently of the low-angle amber that is lighting the tiles.
      if (sunMesh && sunMesh.material) {
        sunMesh.material.color.copy(sunLightRef.color).lerp(solarWhite, lightPass.coreLift * sunsetW);
      }
    }
    skyUniformsStageB.uSunsetW.value = sunsetW;
    skyUniformsStageB.uBlueW.value = blueW;
    skyUniformsStageB.uDuskW.value = duskW;
    skyUniformsStageB.uRainW.value = rain;
    skyUniformsStageB.uSnowW.value = snow;
    skyUniformsStageB.uClearW.value = clear;

    if (skyUniformsStageB.uMoonMat) {
      skyUniformsStageB.uMoonMat.uniforms.uRainDim.value = rain;
    }

    // Swap procedural PMREM environment smoothly among day, sunset & night
    if (envMapDay && envMapSunset && envMapNight) {
      const targetEnv = night >= 0.38 ? envMapNight : (sunsetW > 0.35 ? envMapSunset : envMapDay);
      if (scene.environment !== targetEnv) scene.environment = targetEnv;
    }

    // Balanced ACESFilmic exposure across all moods
    renderer.toneMappingExposure = 1.04 - night * 0.08 + sunsetW * 0.02 + (rain + snow) * 0.04;

    // Daytime & sunset warm landscape bounce light + sakura shadow-fill rim
    const clearGain = Math.max(0, 1.0 - rain * 0.80 - snow * 0.70);
    plazaWarmBounce.color.copy(_bounceDay).lerp(_bounceSunset, sunsetW);
    plazaWarmBounce.intensity = (dayOnly * 0.38 + sunsetW * 0.48) * clearGain;
    sakuraSoftRim.color.copy(_rimDay).lerp(_rimSunset, sunsetW);
    sakuraSoftRim.intensity = (dayOnly * 0.16 + sunsetW * 0.20) * clearGain;

    // Silvery-blue celestial moonlight shimmer on station tiles, fountain water & sakura tips
    moonRimLight.intensity = (blueW * 0.18 + duskW * 0.28) * (1.0 - rain * 0.55);

    // Subtle volumetric daytime sunbeams slanting across station forecourt & sakura trees (kept low inside diorama volume)
    const beamStrength = (dayOnly * 0.024 + sunsetW * 0.032) * Math.max(0, 1.0 - rain * 1.1 - snow * 1.1);
    if (sunLightRef) {
      _sunVec.copy(sunLightRef.position).normalize();
      _tmpQuat.setFromUnitVectors(_upVec, _sunVec);
    }
    for (const b of sunbeamItems) {
      const showB = beamStrength > 0.002;
      b.shaft.visible = showB;
      if (showB) {
        if (sunLightRef) b.shaft.quaternion.copy(_tmpQuat);
        b.mat.uniforms.uColor.value.copy(_beamTintDay).lerp(_beamTintSunset, sunsetW);
        b.mat.uniforms.uOpacity.value = beamStrength * b.weight;
      }
    }

    // Lower the four street circuits independently; preserve the welcome at the station.
    const lampLevel = atmosphereCurrent.lampLight || 0;
    for (const sl of sculptedLamps) {
      if (sl.isStreet) {
        sl.light.intensity = lampLevel * lightPass.streetGain;
      }
    }
    const haloAlpha = T.MathUtils.clamp(lampLevel * lightPass.lanternHalo, 0, 0.34);
    for (const lh of streetLanternHalos) {
      lh.sp.visible = haloAlpha > 0.02;
      lh.mat.opacity = haloAlpha;
    }
    const spillStrength = T.MathUtils.clamp(Math.max(night, sunsetW * 0.19), 0, 1);
    winSpillL.intensity = spillStrength * lightPass.windowSpill;
    winSpillR.intensity = spillStrength * lightPass.windowSpill;
    vendingSpill.intensity = spillStrength * lightPass.vendingSpill;

    // Keep Blotchy Puddles Hidden
    if (Array.isArray(puddleMeshes)) {
      for (const pm of puddleMeshes) {
        if (pm && pm.visible) pm.visible = false;
      }
    }

    // All-Weather Ground Reflection & Flush Night Streetlamp Pools
    if (wetMatRef) {
      const fireStr = sunsetW * 0.36 * (1.0 - rain)
                    + rain * lightPass.rainWarmth * (0.35 * sunsetW + 0.52 * blueW + 0.68 * duskW);
      const dryNightRefl = T.MathUtils.clamp(smoothstep(0.28, 0.85, night) * 0.80 * (1.0 - snow * 0.9), 0, 1);
      const nightPoolGain = Math.min(lightPass.poolCeiling, lampLevel * lightPass.poolGain * smoothstep(0.18, 0.72, night)) * (1.0 - snow * 0.55);

      wetMatRef.uniforms.uRainDirect.value = rain;
      wetMatRef.uniforms.uDryNightRefl.value = dryNightRefl;
      wetMatRef.uniforms.uNightPoolGain.value = nightPoolGain;
      wetMatRef.uniforms.uSnowCover.value = snow;
      wetMatRef.uniforms.uFireStrength.value = fireStr;
      wetMatRef.uniforms.uFireGlow.value.copy(_fireColSunset).lerp(_fireColStorm, rain).lerp(_winterGlow, snow * 0.7);
      wetMatRef.uniforms.uLampStrength.value = lampLevel;

      const effWetActive = Math.max(wetMatRef.uniforms.uWetness.value || 0, rain * 0.84) > 0.03;
      const showWetMesh = (effWetActive || dryNightRefl > 0.03 || nightPoolGain > 0.02) && snow < 0.45;
      for (const wm of wetGroundMeshes || []) {
        if (wm) wm.visible = showWetMesh;
      }

      // Slots 0..5: exterior street & porch lamps
      const lampGain = T.MathUtils.clamp(lampLevel * 0.80 + rain * 0.07, 0, 0.85);
      for (let i = 0; i < 6; i++) {
        const [lx, ly, lz, lrad] = staticLampCoords[i];
        reflPosArr[i].set(lx, lz, ly, lrad);
        reflColArr[i].set(1.0, 0.68, 0.30, lampGain);
      }
      // Slots 6..7: station window & vending glow zones
      reflPosArr[6].set(-0.8, -0.35, 2.2, 1.35);
      reflColArr[6].set(1.0, 0.76, 0.44, spillStrength * 0.64);
      reflPosArr[7].set(4.7, -0.35, 1.9, 0.95);
      reflColArr[7].set(1.0, 0.84, 0.56, spillStrength * 0.42);

      // Slots 8..9: intersection traffic signals
      for (let sIdx = 0; sIdx < 2; sIdx++) {
        const slot = 8 + sIdx;
        if (sIdx < activeSignalPoles.length) {
          const sp = activeSignalPoles[sIdx];
          sp.grp.getWorldPosition(sp.world);
          let maxR = 0, maxG = 0, maxB = 0, bestI = 0;
          for (const m of sp.mats) {
            const lum = m.color.r + m.color.g + m.color.b;
            if (lum > bestI) { bestI = lum; maxR = m.color.r; maxG = m.color.g; maxB = m.color.b; }
          }
          reflPosArr[slot].set(sp.world.x, sp.world.z, 3.6, 1.1);
          reflColArr[slot].set(maxR, maxG, maxB, (0.35 + 0.65 * night) * Math.max(rain, dryNightRefl * 0.55));
        } else {
          reflColArr[slot].set(0, 0, 0, 0);
        }
      }
      // Slots 10..11: nearest moving vehicle headlamps
      const carLightGain = T.MathUtils.clamp(Math.max(night, rain * 0.9, snow * 0.45), 0, 1);
      for (let cIdx = 0; cIdx < 2; cIdx++) {
        const slot = 10 + cIdx;
        if (cIdx < movingCarHeadActors.length) {
          const carHead = movingCarHeadActors[cIdx];
          const cg = carHead.parent;
          if (cg && cg.visible) {
            cg.getWorldPosition(_tmpCarPos);
            _tmpCarFwd.set(0, 0, -1).applyQuaternion(cg.getWorldQuaternion(_tmpQuat));
            reflPosArr[slot].set(_tmpCarPos.x + _tmpCarFwd.x * 1.6, _tmpCarPos.z + _tmpCarFwd.z * 1.6, 0.55, 0.85);
            reflColArr[slot].set(1.0, 0.88, 0.65, carLightGain * 0.45 * lensVisibility(carHead, roadClip));
            continue;
          }
        }
        reflColArr[slot].set(0, 0, 0, 0);
      }
    }

    // Road vehicle flares & volumetric cones
    const carActiveGain = T.MathUtils.clamp(Math.max(night * 0.95, rain * 0.75, snow * 0.48), 0, 1);
    for (const item of carFlareItems) {
      const a = item.owner;
      const gain = a.auto && a.gain > 0 ? a.gain * lensVisibility(a, roadClip) : 0;
      const on = gain > 0 && carActiveGain > 0.03;
      if (item.kind === 'head') {
        item.flare.visible = on;
        item.flareMat.opacity = on ? T.MathUtils.clamp(0.39 * carActiveGain * gain, 0, 0.52) : 0;
        item.beamCone.visible = on;
        item.beamMat.uniforms.uOpacity.value = on ? (lightPass.carBeam * carActiveGain + 0.014 * rain) * gain : 0;
        if (a.beam && a.auto) {
          // The base car writes a much brighter ground wash every frame. Set, do not compound.
          a.beam.visible = on;
          a.beam.material.opacity = on ? (lightPass.carWash * carActiveGain + 0.035 * rain) * gain : 0;
        }
      } else {
        item.flare.visible = on;
        item.flareMat.opacity = on ? T.MathUtils.clamp(0.36 * carActiveGain * gain, 0, 0.5) : 0;
      }
    }

    // Sakura Express East Lead Cab flares & volumetric beam cones
    const rainGain = smoothstep(0.04, 0.62, rain);
    const duskGain = smoothstep(0.08, 0.72, night);
    const trainBeamGain = Math.max(rainGain * 0.92, duskGain, snow * 0.55);
    const trainOp = trainLights && trainLights[0] && trainLights[0].parent && trainLights[0].parent.parent
      ? (trainLights[0].parent.parent.visible ? 1.0 : 0.0)
      : 1.0;

    for (const tItem of trainFlareItems) {
      const head = tItem.owner;
      const edgeGain = lensVisibility(head, head.material.clippingPlanes) * trainOp;
      const gain = head.auto ? edgeGain * head.gain * trainBeamGain : 0;
      const show = gain > 0.008;
      tItem.flare.visible = show;
      tItem.flareMat.opacity = show ? Math.min(gain * 0.34, 0.5) : 0;
      tItem.beamCone.visible = show;
      tItem.beamMat.uniforms.uOpacity.value = show ? (lightPass.trainBeam + 0.015 * rainGain) * gain : 0;
      // Also cap the original three optical sheets after their per-frame update.
      // Preserve tunnel fade, user gain overrides, and the red marker circuit.
      if (head.auto && head.fx) for (const fx of head.fx) {
        const cap = fx.kind === 'cone' ? 0.12 : fx.kind === 'ground' ? 0.33 : 0.37;
        fx.mat.opacity = Math.min(fx.mat.opacity, cap * edgeGain * head.gain);
        if (edgeGain === 0) fx.fx.visible = false;
      }
    }
  };

  if (window.sakuraAtmosphere && window.sakuraAtmosphere.getState) {
    const initState = window.sakuraAtmosphere.getState();
    if (window.sakuraAtmosphere.setTime) window.sakuraAtmosphere.setTime(initState.time);
  }
  window.__sakuraStageBSync(0, 0, 0, true);
})();
