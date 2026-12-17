import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
// ─────────────────────────────────────────────────────────────
//  Hall3D — the armour hall in three.js.
//
//  • A curved wall of lit display cases that slides with the timeline,
//    a podium with a glowing ring, a glossy reflective floor and bloom.
//  • Each suit is either:
//      – a real 3D model, if assets/models/<id>.glb exists → spins 360°, or
//      – its photo, turned into a lit relief mesh from a depth map built
//        out of its silhouette → turns about ±30°.
//  • Suits swap with a "nanotech" assembly: the new suit forms from the feet
//    up along a glowing, noisy front while the old one dissolves.
// ─────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const TW = 640, TH = 800;
const DW = 128, DH = 160;       // depth map
const TOP = 0.33;               // podium top surface (world units)
const SUIT_H = 2.08;            // height of a photo suit's canvas (the suit itself fills 94%)
const MODEL_H = 1.95;           // height 3D models are scaled to
const R = 4.3, STEP = 0.29;     // display-case arc radius and angle between cases
const PAD = 4;
const FX = new URLSearchParams(location.search).get('fx') === 'nano' ? 'nano' : 'spin';   // suit change style ('spin' = focus blend)
const BLUR = 0.03;   // blur radius at its softest (texture widths)
// Carousel layout: side offset, depth and shrink for the first neighbour (CX, CZ, CS) and each one after (…2),
// the inward turn of a neighbour (radians), and how soft the side suits are (fraction of BLUR).
const CX = 1.12, CX2 = 0.75, CZ = 1.2, CZ2 = 0.7, CS = 0.24, CS2 = 0.1, CR = 0.3, CB = 0.75;                  // empty cases before the first / after the last suit

/* ── Image helpers ───────────────────────────────────────── */
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function colourCanvas(img) {
  const c = canvas(TW, TH);
  const w = img.naturalWidth || TW, h = img.naturalHeight || TH, k = Math.min(TW / w, TH / h);
  c.getContext('2d').drawImage(img, (TW - w * k) / 2, TH - h * k, w * k, h * k);
  return c;
}

// Distance-to-edge → rounded "inflated" depth (0 at the outline, 1 at the thickest point).
function depthField(colour) {
  const c = canvas(DW, DH), x2 = c.getContext('2d');
  x2.drawImage(colour, 0, 0, DW, DH);
  const px = x2.getImageData(0, 0, DW, DH).data, N = DW * DH, R2 = Math.SQRT2;
  let d = new Float32Array(N);
  for (let i = 0; i < N; i++) d[i] = px[i * 4 + 3] > 110 ? 1e6 : 0;
  for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
    const i = y * DW + x; if (!d[i]) continue;
    let v = Math.min(d[i], x > 0 ? d[i - 1] + 1 : 1, y > 0 ? d[i - DW] + 1 : 1);
    if (y > 0) v = Math.min(v, x > 0 ? d[i - DW - 1] + R2 : 1, x < DW - 1 ? d[i - DW + 1] + R2 : 1);
    d[i] = v;
  }
  for (let y = DH - 1; y >= 0; y--) for (let x = DW - 1; x >= 0; x--) {
    const i = y * DW + x; if (!d[i]) continue;
    let v = Math.min(d[i], x < DW - 1 ? d[i + 1] + 1 : 1, y < DH - 1 ? d[i + DW] + 1 : 1);
    if (y < DH - 1) v = Math.min(v, x < DW - 1 ? d[i + DW + 1] + R2 : 1, x > 0 ? d[i + DW - 1] + R2 : 1);
    d[i] = v;
  }
  let max = 1; for (let i = 0; i < N; i++) max = Math.max(max, d[i]);
  for (let i = 0; i < N; i++) d[i] = Math.pow(d[i] / max, 0.55);
  for (let pass = 0; pass < 3; pass++) {
    const o = new Float32Array(N);
    for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < DW && yy < DH) { s += d[yy * DW + xx]; n++; }
      }
      o[y * DW + x] = s / n;
    }
    d = o;
  }
  return d;
}

function fieldCanvas(d) {
  const c = canvas(DW, DH), x2 = c.getContext('2d'), im = x2.createImageData(DW, DH);
  for (let i = 0; i < d.length; i++) { const v = Math.round(d[i] * 255); im.data.set([v, v, v, 255], i * 4); }
  x2.putImageData(im, 0, 0); return c;
}

function normalCanvas(d, strength = 6) {
  const c = canvas(DW, DH), x2 = c.getContext('2d'), im = x2.createImageData(DW, DH);
  const at = (x, y) => d[Math.min(DH - 1, Math.max(0, y)) * DW + Math.min(DW - 1, Math.max(0, x))];
  for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
    const nx = -(at(x + 1, y) - at(x - 1, y)) * strength;
    const ny = (at(x, y + 1) - at(x, y - 1)) * strength; // canvas rows run downward
    const l = Math.hypot(nx, ny, 1);
    im.data.set([(nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * DW + x) * 4);
  }
  x2.putImageData(im, 0, 0); return c;
}

function brickTexture() {
  const c = canvas(256, 640), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 640);
  g.addColorStop(0, '#55575c'); g.addColorStop(0.12, '#3b3c40'); g.addColorStop(1, '#1b1c1e');
  x.fillStyle = g; x.fillRect(0, 0, 256, 640);
  x.fillStyle = 'rgba(0,0,0,.38)';
  for (let y = 0; y < 640; y += 34) {
    x.fillRect(0, y, 256, 3);
    const off = (y / 34) % 2 ? 0 : 64;
    for (let bx = off; bx < 256; bx += 128) x.fillRect(bx, y, 3, 34);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function grateTexture() {
  const S = 1024, c = canvas(S, S), x = c.getContext('2d'), m = S / 2;
  x.fillStyle = '#4a4b50'; x.fillRect(0, 0, S, S);
  x.fillStyle = 'rgba(0,0,0,.55)';
  for (let y = 0; y < S; y += 9) for (let xx = (y / 9) % 2 ? 4 : 0; xx < S; xx += 9) {
    x.beginPath(); x.arc(xx, y, 2.4, 0, 7); x.fill();
  }
  x.strokeStyle = '#151517'; x.lineWidth = 26;           // four arms
  for (let a = 0; a < 4; a++) {
    const an = a * Math.PI / 2 + Math.PI / 4;
    x.beginPath(); x.moveTo(m + Math.cos(an) * 260, m + Math.sin(an) * 260); x.lineTo(m + Math.cos(an) * 500, m + Math.sin(an) * 500); x.stroke();
  }
  x.strokeStyle = '#8a8c90'; x.lineWidth = 6; x.beginPath(); x.arc(m, m, 505, 0, 7); x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

function radialTexture() {
  const c = canvas(256, 256), x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function makeU() {
  return { uProg: { value: 1 }, uMode: { value: 1 }, uLive: { value: 0 }, uTime: { value: 0 }, uRot: { value: 0 }, uGlow: { value: new THREE.Color() },
           uBlur: { value: 0 }, uFade: { value: 1 }, uRefl: { value: 0.22 } };
}

// Sampled midtones from assets/suits. Gains compensate for the studio environment
// and each asset's baked lighting. Keep direct reflections and emission separate.
const referencePaint = {
  mk01: { gain: [.46,.45,.40] },
  mk02: { gain: [.58,.58,.54] },
  mk03: { red: 0xca2d46, gold: 0xb3a583, gain: [1,1,1] },
  mk07: { red: 0x742028, gold: 0xaf9d66, gain: [.88,.83,.77] },
  mk42: { red: 0x59171b, gold: 0x806955, gain: [.70,.68,.66] },
  mk44: { red: 0x60272b, gold: 0x967d54, gain: [.84,.84,.84] },
  mk50: { red: 0x681a29, gold: 0xcbb680, gain: [.66,.6,.61] },
  mk85: { red: 0x781831, gold: 0xb69a65, gain: [.86,.78,.77] },
};

function dissolve(mat, u, finish) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    const palette = mat.userData.referencePaint;
    if (palette) {
      sh.uniforms.studioGain = { value: new THREE.Vector3(...palette.gain) };
      sh.fragmentShader = 'uniform vec3 studioGain;\n' + sh.fragmentShader.replace(
        '#include <opaque_fragment>', `
          vec3 reflected = max(outgoingLight - totalEmissiveRadiance, vec3(0.));
          outgoingLight = reflected * mix(studioGain, vec3(1.), smoothstep(.65,2.,max(reflected.r,max(reflected.g,reflected.b)))) + totalEmissiveRadiance;
          #include <opaque_fragment>`);
    }
    if (mat.userData.blueEyes) {
      // Mark II face atlas, in 512-unit UV coordinates. Keep the light on the visor.
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec2 visor = vMapUv * 512.;
        vec2 offset = visor - vec2(visor.x < 256. ? 201. : 315., 335.);
        float dist = length(max(abs(offset) - vec2(20., 1.5), 0.));
        float core = 1. - smoothstep(2., 5.5, dist);
        totalEmissiveRadiance += vec3(.035,.47,1.75) * core
          + vec3(.0,.16,.78) * exp(-dist * dist / 78.);
      `);
    }
    if (finish) {
      sh.uniforms.paintExposure = { value: mat.userData.paintExposure ?? 1 };
      const { red, gold } = palette;
      sh.uniforms.armorRed = { value: new THREE.Color(red) };
      sh.uniforms.armorGold = { value: new THREE.Color(gold) };
      sh.fragmentShader = 'uniform float paintExposure; uniform vec3 armorRed, armorGold;\n' + sh.fragmentShader;
    }
    if (finish === 'mark3') {
      // Riley's mesh is Z-up. Keep the thigh inlays fixed to the spinning armor.
      sh.vertexShader = 'varying vec3 armorPos;\n' + sh.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\narmorPos = position / 2305.2;');
      sh.fragmentShader = 'varying vec3 armorPos;\n' + sh.fragmentShader.replace(
        '#include <map_fragment>', `#include <map_fragment>
          vec3 base = diffuseColor.rgb;
          float colorMask = smoothstep(.22,.68,(base.r-base.b)/max(.001,base.r));
          float gold = smoothstep(.13,.36,base.g/max(.001,base.r));
          float h = armorPos.z;
          float x = abs(armorPos.x);
          float edge = abs(x - (.085 - .11*(h-.3)));
          float panel = min(h-.292-edge*.55, .496-h-edge*.65);
          panel = min(panel, .044-edge);
          float thigh = smoothstep(-.002,.002,panel) * smoothstep(.01,.035,-armorPos.y);
          float trim = max(thigh, gold * smoothstep(.72,.75,h + .12*step(.12,x)));
          float grain = clamp(base.r / mix(.32,.85,gold),0.,1.4);
          vec3 enamel = mix(armorRed,armorGold,trim);
          diffuseColor.rgb = mix(base, enamel * grain, colorMask);
        `);
    } else if (finish) {
      if (finish === 'nano') {
        sh.vertexShader = 'varying vec3 nanoPos;\n' + sh.vertexShader.replace(
          '#include <begin_vertex>', '#include <begin_vertex>\nnanoPos = position / 2.024;');
        sh.fragmentShader = 'varying vec3 nanoPos;\n' + sh.fragmentShader;
      }
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        vec3 paint = diffuseColor.rgb;
        float chroma = max(.0001, paint.r - min(paint.g, paint.b));
        float hue = (paint.g - paint.b) / chroma;
        float mask = smoothstep(.18,.44,chroma/max(.001,paint.r))
                   * smoothstep(-.4,-.18,hue) * (1.-smoothstep(.9,1.05,hue));
        float trim = smoothstep(.16,.31,hue);
        ${finish === 'nano' ? `
          // The faceplate texture has a copper cast, with a red crown and jaw.
          float face = smoothstep(.881,.897,nanoPos.z)*(1.-smoothstep(.973,.987,nanoPos.z))
            * (1.-smoothstep(.024,.038,abs(nanoPos.x))) * step(.05,-nanoPos.y);
          trim = max(trim, face);
          mask = max(mask, face * smoothstep(.03,.18,paint.r));
        ` : ''}
        float grain = ${finish === 'riley' ? 'clamp(paint.r / mix(.32,.85,trim),0.,1.4)' :
          'paintExposure * clamp(1.4 * sqrt(paint.r), .04, 1.15)'};
        diffuseColor.rgb = mix(paint, mix(armorRed,armorGold,trim)*grain, mask);
        ${finish === 'nano' ? 'diffuseColor.rgb *= 1. + .55 * face * mask;' : ''}
      `);
    }
  };
  mat.customProgramCacheKey = () => mat.userData.blueEyes ? 'mk02-blue-eyes' : finish || (mat.userData.referencePaint ? 'graded-metal' : 'nanotech-suitup-v2');
}

// Sample progressively smaller mip levels for out-of-focus neighbors.
function photoMaterial(map, u, reflection = false) {
  const mat = new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, u);
    shader.fragmentShader = 'uniform float uBlur, uFade, uRefl;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', `
        float radius = uBlur + ${reflection ? '.012' : '0.'};
        float level = log2(max(1., radius * ${TH}.0));
        vec4 sampleColor = textureLod(map, vMapUv, level);
        diffuseColor *= sampleColor;
        diffuseColor.a *= uFade;
        ${reflection ? 'diffuseColor.a *= uRefl * (1. - smoothstep(.012, .3, vMapUv.y));' : ''}
      `);
  };
  mat.customProgramCacheKey = () => reflection ? 'floor-photo' : 'suit-photo';
  return mat;
}

/* ── Build the hall ─────────────────────────────────────── */
export async function createHall(cv, S, imgs, requestDraw) {
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'default' });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.NeutralToneMapping;    // keeps whites white
  renderer.toneMappingExposure = 1.0;

  // Clean white studio: nothing competes with the suit.
  const scene = new THREE.Scene();
  const BG = new THREE.Color(0xf3f3f1);
  // no scene.background: the canvas is transparent over the page's backdrop
  scene.fog = new THREE.Fog(0xf3f3f1, 9, 17);         // floor fades into the backdrop, no horizon line
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.15;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  const LOOK = new THREE.Vector3(0, 1.16, 0);

  pmrem.dispose();

  /* Lights */
  // Soft, even studio light from the front. No back/rim lights: on photo cut-outs they
  // only light up the outline and draw a white edge around the suit.
  scene.add(new THREE.HemisphereLight(0xffffff, 0xdedcd8, 0.9));
  const key = new THREE.DirectionalLight(0xffffff, 0.9); key.position.set(-2.5, 3.5, 4.5); scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.45); fill.position.set(2.5, 1.5, 5); scene.add(fill);
  const spot = new THREE.SpotLight(0xffffff, 3, 12, 0.42, 0.9, 1.2);
  spot.position.set(0, 6, 2.2); spot.target.position.set(0, 1, 0); scene.add(spot, spot.target);

  /* Hall: everything that hides in "Suit" mode */
  const hall = new THREE.Group(); scene.add(hall);

  // Let the selected backdrop shine through the wall,
  // shading its base where light falls off at the floor joint.
  const studio = new THREE.Group();
  // Project the supplied cathedral plate from the fixed Doom camera.
  const cathedral = new THREE.TextureLoader().load('assets/doom-cathedral.png', requestDraw);
  const lighting = {
    roomLight: {value:1}, seamY: {value:.35}, cathedral: {value:cathedral},
    doom: {value:false}, minimal: {value:true}, tint: {value:new THREE.Vector3()}
  };
  studio.renderOrder = -3000; // Draw the floor before shadows and side previews.
  studio.visible = false; // Exclude the room from the cached suit previews.
  scene.add(studio);
  const setback = 3.6;
  const studioFloor = TOP - .205;
  const seam = new THREE.Vector3();
  function studioPlane(fragmentShader, isFloor = false) {
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(16, 14),
      new THREE.ShaderMaterial({
        uniforms: lighting, transparent: true, depthWrite: false,
        vertexShader: `
          varying vec2 panel; varying vec3 projection;
          void main() {
            panel = vec2(position.x, 7.0 ${isFloor ? "-" : "+"} position.y);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
            projection = gl_Position.xyw;
          }`,
        fragmentShader: 'uniform float roomLight, seamY; uniform sampler2D cathedral; varying vec3 projection; uniform bool doom, minimal; uniform vec3 tint; varying vec2 panel;\n' + fragmentShader
      }));
    surface.renderOrder = -2000;
    studio.add(surface);
    return surface;
  }
  const backWall = studioPlane(`
    void main() {
      float shade = .46*exp(-panel.y*3.2) + .32*exp(-panel.y*42.);
      if (doom) {
        vec2 uv = .5 + .5 * projection.xy / projection.z;
        // Retain only the flanking windows, keeping the centre clear for the halo.
        float side = smoothstep(.18,.25,abs(uv.x-.5));
        float y = clamp((uv.y-seamY)*1.38,0.,.61);
        vec3 glass = texture2D(cathedral,vec2(uv.x,.386+y)).rgb;
        float mask = side*(1.-smoothstep(.34,.61,y));
        vec3 fog = mix(vec3(.6,.48,.26),vec3(.055,.17,.11),smoothstep(0.,.52,panel.y));
        gl_FragColor = vec4(roomLight*mix(fog,glass*vec3(.52,.63,.52),mask),
          max(.76*mask,.74*exp(-panel.y*2.6)));
      } else gl_FragColor = vec4(.025,.021,.025,shade*(minimal ? .24 : .92));
    }`);
  backWall.position.set(0, studioFloor + 7, -setback);
  const ground = studioPlane(`
    void main() {
      float d = panel.y;
      float x = panel.x;
      float light = exp(-.68*x*x-.115*(d-2.6)*(d-2.6));
      float edge = exp(-d*2.8) * exp(-.32*x*x);
      float shade = exp(-4.*x*x-.95*(d-3.15)*(d-3.15));
      vec3 color = vec3(.005,.028,.022) + vec3(.044,.28,.19)*light
        + vec3(.045,.15,.105)*edge;
      color *= (1.-.62*shade)*(1.-.52*exp(-d*18.));
      if (doom) {
        vec2 uv = .5 + .5 * projection.xy / projection.z;
        // Keep the circular inlay in front of the steps, then dim under the dial.
        float depth = clamp((seamY-uv.y)/seamY,0.,1.);
        vec3 stone = texture2D(cathedral,vec2(uv.x,.35-.35*pow(depth,1.48))).rgb;
        color = stone * (.65-.47*smoothstep(.40,.75,depth));
      } else {
        if (minimal) {
          float base = .953 - .092*exp(-d*.64) - .033*(1.-light)*exp(-d*.38);
          color = vec3(base,base,base-.008) + .024*light;
        } else {
          color = vec3(.003,.004,.005) + (.045 + .46*light + .23*edge)*tint;
          color *= (1.-.52*shade)*(1.-.52*exp(-d*18.));
        }
      }
      gl_FragColor = vec4(color*roomLight,1.);
    }`, true);
  ground.rotation.x = -Math.PI/2;
  ground.position.set(0, studioFloor, 7-setback);
  // Contact shadows beneath the boots.
  const shadowTex = radialTexture();
  const shadowMat = (o) => new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: o, depthWrite: false });

  // Faceted stone treads with a narrow brass lip and darker vertical risers.
  const podium = new THREE.Group();
  studio.add(podium);
  const steps = 6;
  const rise = (TOP-studioFloor)/steps;
  const stepMaterial = new THREE.ShaderMaterial({
    uniforms: { roomLight:lighting.roomLight },
    vertexShader: `
      varying vec3 point;
      varying float tread;
      void main(){
        point = position;
        tread = normal.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec3 point;
      varying float tread;
      uniform float roomLight;
      void main(){
        float grain = fract(sin(dot(floor(point.xy*540.),vec2(43.7,19.1)))*14371.3);
        float gold = exp(-point.x*point.x*12.);
        float lip = smoothstep(.009,.017,point.y);
        vec3 stone = mix(vec3(.035,.048,.045),vec3(.19,.14,.085),gold);
        vec3 trim = mix(vec3(.10,.24,.18),vec3(.96,.72,.39),gold);
        gl_FragColor = vec4(roomLight*(stone + trim*(lip*.72 + tread*.17))*(.72+.36*grain),1.);
      }`
  });
  for (let i=0; i<steps; i++) {
    const r = .87 - .069*i;
    const geo = new THREE.CylinderGeometry(r-.004,r,rise,8,1,false,Math.PI/8);
    const step = new THREE.Mesh(geo,stepMaterial);
    step.position.y = studioFloor + rise*(i+.5);
    podium.add(step);
  }
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(2.65,2.65),shadowMat(.9));
  pool.rotation.x = -Math.PI/2;
  pool.position.y = studioFloor + .001;
  pool.renderOrder = -1500;
  podium.add(pool);


  /* Suit textures (shared by the podium suit and its display case) */
  // Same height, centre line and (near) width for every suit, then the same colour/exposure.
  const colours = window.SuitGrade ? window.SuitGrade.fitAll(imgs, TW, TH) : imgs.map(colourCanvas);
  if (window.SuitGrade) window.SuitGrade.normalizeAll(colours);   // same exposure & white balance for every suit
  const tex = colours.map((colour) => {
    const col = new THREE.CanvasTexture(colour); col.colorSpace = THREE.SRGBColorSpace; col.anisotropy = 1;
    return { col };
  });

  const bays = [];   // (display-case wall removed: plain white studio)

  /* Suits on the turntable */
  const turntable = new THREE.Group(); scene.add(turntable);


  function photoSuit(t) {
    const g = new THREE.PlaneGeometry(SUIT_H * TW / TH, SUIT_H, 1, 1);
    g.translate(0, SUIT_H / 2 + TOP - 0.012 * SUIT_H - 0.005, 0); // soles on the podium
    const u = makeU();
    const mat = photoMaterial(t.col, u);
    const group = new THREE.Group();
    group.add(new THREE.Mesh(g, mat));
    const rmat = photoMaterial(t.col, u, true);
    const refl = new THREE.Mesh(g, rmat);
    refl.scale.y = -1; refl.position.y = 2 * TOP; refl.renderOrder = -1;
    group.add(refl);
    return { group, u, model: false, refl };
  }

  // Share geometry and texture storage, with independent transforms and materials.
  const models = new Map();
  async function loadModel(url) {
    // GLTFLoader may resolve even when a texture failed to load.
    for (let attempt = 0; ; attempt++) {
      const manager = new THREE.LoadingManager();
      let missing;
      manager.onError = path => { missing = path; };
      try {
        const model = await new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder).loadAsync(url.replace(/\.gltf$/, '.glb') + (url.includes('grant-riley') || url.endsWith('mk50.glb') ? '?v=2' : ''));
        if (!missing || attempt === 2) return model;
      } catch (error) {
        if (attempt === 2) throw error;
      }
      await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
    }
  }
  // Lens endpoints in a frontal 250-unit helmet frame spanning 15% of suit height.
  // Trace the surface so the lenses follow the curve of each faceplate.
  function addVisor(root, url, u, height) {
    const lenses = url.includes('/mk01/') ? [[107,114,140,116],[166,116,199,114]]
      : url.endsWith('mk42.glb') ? [[75,126,105,130],[145,130,175,126]]
      : url.includes('/mk44/') ? [[31,116,72,131],[111,131,151,116]] : null;
    if (!lenses) return;
    root.updateMatrixWorld(true);
    const unit = height * .15 / 250;
    const ray = new THREE.Raycaster();
    ray.ray.direction.set(0,0,-1);
    const steel = url.includes('/mk01/');
    const half = steel ? 8 : 4.5;
    const strips = [];
    for (const [x1,y1,x2,y2] of lenses) {
      const geom = new THREE.PlaneGeometry(1,1,8,2);
      const pos = geom.attributes.position;
      const depths = [];
      for (let j=0; j<=8; j++) {
        const x = (x1+(x2-x1)*j/8-125)*unit;
        const y = TOP + height*1.01 - (y1+(y2-y1)*j/8)*unit;
        ray.ray.origin.set(x,y,4);
        depths.push(ray.intersectObject(root,true)[0]?.point.z ?? -1);
      }
      const front = Math.max(...depths);
      for (let j=0; j<pos.count; j++) {
        const f = j%9 / 8;
        const x = (x1+(x2-x1)*f-125)*unit;
        const y = TOP + height*1.01 - (y1+(y2-y1)*f + (Math.floor(j/9)-1)*half*3)*unit;
        const z = Math.max(front-12*unit,depths[j%9])+unit*2;
        const v = root.worldToLocal(new THREE.Vector3(x,y,z));
        pos.setXYZ(j,v.x,v.y,v.z);
      }
      geom.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({color:0,transparent:true,depthWrite:false,emissive:0xffffff});
      dissolve(mat,u);
      const compile = mat.onBeforeCompile;
      mat.onBeforeCompile = sh => {
        compile(sh);
        sh.vertexShader = 'varying vec2 lensUV;\n'+sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlensUV=uv;');
        sh.fragmentShader = 'varying vec2 lensUV;\n'+sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          vec2 p = abs(lensUV-.5);
          float lens = length(vec2(max(p.x-.37,0.)*1.3,p.y));
          float core = 1.-smoothstep(.11,.19,lens);
          diffuseColor.a = (1.-smoothstep(.41,.5,p.x)) * (1.-smoothstep(.14,.48,lens));
          totalEmissiveRadiance = vec3(.035,.47,1.75)*core + vec3(0.,.16,.78)*exp(-12.*lens*lens);
        `);
        if (url.includes('/mk44/')) {
          sh.fragmentShader = sh.fragmentShader.replace('vec3(.035,.47,1.75)*core + vec3(0.,.16,.78)', 'vec3(1.5,1.8,2.)*core + vec3(.32,.45,.6)');
        }
      };
      mat.customProgramCacheKey = () => url.includes('/mk44/') ? 'visor-white' : 'visor-light';
      strips.push(new THREE.Mesh(geom,mat));
    }
    root.add(...strips);
  }

  // Mark 44 shares a single alloy across most panels. Store coordinates in
  // thousandths of standing height so paint follows the mesh during rotation.
  function paint44(o, mat, box, u) {
    const part = o.name.split('_')[0];
    const {red,gold} = referencePaint.mk44;
    const steel = 0x29262a;
    const dark = /^(Object087|Object088|Object080|Object081|Object015|Object078|Object074|Object079|Cylinder019|Cylinder020|Object092)$/.test(part);
    const brass = /^(Object005|Object073|Object034|Object059)$/.test(part) || part.startsWith('Cylinder') && !dark;
    mat.color.setHex(dark ? steel : brass ? gold : red);
    mat.emissive.setHex(part === 'Object086' ? 0xf0f7ff : 0);
    mat.emissiveIntensity = 2.5;
    mat.envMapIntensity = .81;
    mat.metalness = dark ? .78 : brass ? .72 : .61;
    mat.roughness = brass ? .47 : .39;
    dissolve(mat,u);
    const regions = {
      Plane002: `
        float x = abs(p.x+18.);
        if (p.z>112. && p.y>24. && p.y<111. && x<52.-max(0.,p.y-77.)*.58) base=brass;
        if (p.y<41. && x<14.+(41.-p.y)*.28) base=wine;
        if (p.y>123. || (x>58. && p.z>60. && p.y>64.)) base=steel;`,
      Plane004: `
        float x = abs(p.x+14.);
        if (p.z>95. && p.y<172. && p.y>116. && (abs(x-91.)<7. || abs(x-118.)<7.)) base=brass;
        if (p.y<67. && x>121. && x<145.) base=brass;`,
      Plane006: 'if(p.y>353. && p.y<381. && abs(p.x+10.)<70.) base=brass;',
      Object083: 'if(p.y<389. && abs(p.x+10.)<81.) base=brass;',
      Plane009: 'if(p.y>261.) base=steel; else if(p.y<199.) base=brass;',
      Plane014: 'if(p.y>291.) base=steel; else if(p.y<229.) base=brass;',
      Object006: 'if(p.x>369.) base=brass; else if(p.y<280.) base=steel; else if(p.y>445. && p.y<474.) base=brass;',
      Object065: 'if(p.x< -367.) base=brass; else if(p.y<314.) base=steel; else if(p.y>493. && p.y<522.) base=brass;',
      Plane010: 'if(p.y>967.) base=steel;',
      Plane016: 'if(p.y>967.) base=steel;',
      Object005: `if(p.y>671.) base=steel;
        float r=length(vec2(p.x-164.,p.y-704.));
        if(p.z>75. && r<33.) {
          base=steel;
          totalEmissiveRadiance += vec3(1.35,1.65,2.)*(1.-smoothstep(1.4,3.,abs(r-15.)));
        }`,
      Object073: 'if(p.y>664.) base=steel;',
    };
    for (const key of ['Plane013','Plane015']) regions[key] = `
      float x=abs(p.x);
      if(p.y>605.) base=steel;
      else if(p.y>585. || (p.y>448. && p.y<535. && abs(mod(p.y-448.,46.)-8.)<7. && x>94. && x<133.)) base=brass;`;
    for (const key of ['default','default001']) regions[key] = `
      float r=length(vec2(p.x-${key==='default'?'164.':'(-177.)'},p.y-${key==='default'?'704.':'719.'}));
      if(p.z>${key==='default'?'33.':'112.'} && r<34.) {
        base=steel;
        totalEmissiveRadiance += vec3(1.35,1.65,2.)*(1.-smoothstep(1.4,3.,abs(r-15.)));
      }
      if(p.y>759. && p.y<778. && r<68.) base=brass;`;
    if (!regions[part]) return;
    const geo=o.geometry, count=geo.attributes.position.count;
    const pts = new THREE.BufferAttribute(new Float32Array(count*3),3);
    const v=new THREE.Vector3(), mid=box.getCenter(new THREE.Vector3()), scale=1000/(box.max.y-box.min.y);
    for(let j=0;j<count;j++){
      o.getVertexPosition(j,v).applyMatrix4(o.matrixWorld);
      pts.setXYZ(j,(v.x-mid.x)*scale,(box.max.y-v.y)*scale,(v.z-mid.z)*scale);
    }
    geo.setAttribute('panel44',pts);
    const compile=mat.onBeforeCompile;
    mat.onBeforeCompile=sh=>{
      compile(sh);
      for(const [key,col] of Object.entries({brass:gold,wine:red,steel})) sh.uniforms[key]={value:new THREE.Color(col)};
      sh.vertexShader='attribute vec3 panel44; varying vec3 coord44;\n'+sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ncoord44=panel44;');
      sh.fragmentShader='varying vec3 coord44; uniform vec3 brass,wine,steel;\n'+sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 p=coord44, base=diffuseColor.rgb;
          ${regions[part]}
          diffuseColor.rgb=base;
        }`);
    };
    mat.customProgramCacheKey=()=> 'mk44-'+part;
  }

  async function modelSuit(url, finish, id) {
    const palette = referencePaint[id];
    if (!models.has(url)) models.set(url, loadModel(url));
    const source = (await models.get(url)).scene;
    // Only the shared Riley asset needs cloning. Keep Hulkbuster's skeleton intact.
    const root = url.includes('grant-riley/') ? source.clone() : source;
    const bulky = url.includes('/mk44/');
    const seven = url.includes('/mk07/');
    const endgame = url.includes('/mk85/');
    if (bulky) {
      const base = [];
      root.traverse(o => { if (o.isMesh && o.material.name === 'Material_35') base.push(o); });
      base.forEach(o => o.removeFromParent());
    }
    // The nano suit includes transparent effects extending below the boots.
    root.updateMatrixWorld(true);
    const boundsRoot = url.endsWith("mk50.glb") ? root.getObjectByName("Object_2") : root;
    const box = new THREE.Box3().setFromObject(boundsRoot || root, true), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const k = MODEL_H * (bulky ? .94 : 1) / size.y;
    root.scale.setScalar(k);
    root.position.set(-c.x * k, TOP - box.min.y * k, -c.z * k);
    const u = makeU();
    root.traverse((o) => {
      if (!o.isMesh) return;
      const list = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => { const mm = m.clone();
        mm.userData.referencePaint = palette;
        if (mm.isMeshStandardMaterial) {
          mm.envMap = scene.environment;
          mm.envMapIntensity = url.endsWith('.glb') || endgame || seven || bulky || url.includes('/light/') ? 1.4 : 2.4;
          if (url.includes('/light/')) {
            mm.userData.blueEyes = m.name === 'L_Face';
            // Neutralize the pale blue base while retaining the suit's baked seams.
            mm.color.multiply(new THREE.Color(.54, .49, .46));
            mm.envMapIntensity = 1.05;
            mm.metalness = .89;
            mm.roughness = .94;
          } else mm.metalness *= .78;
        }
        // Compensate for the brighter, less metallic nanotech materials.
        mm.userData.paintExposure = url.endsWith('mk50.glb') ? .65 : endgame ? .68 : 1;
        if (bulky) {
          paint44(o,mm,box,u);
        } else if (palette && seven) {
          const color = {material: palette.red, Gold: palette.gold, Silver: 0xc5c2b9}[m.name];
          if (color) {
            mm.color.setHex(color);
            mm.envMapIntensity = 1.05;
            mm.metalness = .78;
            mm.roughness = .32;
          }
          dissolve(mm, u);
        } else if (!palette || url.includes('/light/') || url.includes('/mk01/')) {
          dissolve(mm, u);
        } else dissolve(mm, u, finish || (id === 'mk50' ? 'nano' : 'enamel'));
        return mm; });
      o.material = Array.isArray(o.material) ? list : list[0];
    });
    addVisor(root, url, u, size.y*k);
    const group = new THREE.Group(); group.add(root);
    return { group, u, model: true };
  }

  async function loadSuit(s, i) {
    const url = s.model || `assets/models/${s.id}.glb`;
    try {
      if (s.model) return await modelSuit(url, s.finish, s.id);
      const r = await fetch(url, { method: 'HEAD' });
      if (r.ok) return await modelSuit(url);
    } catch (err) { console.warn(`Model ${url} failed, using photo`, err); }
    return photoSuit(tex[i]);
  }

  // Keep lightweight image stand-ins until a suit comes into view.
  const suits = tex.map(photoSuit);
  const loading = new Map();
  let selected = -1, nearbyTimer;
  function prepare(i) {
    if (!S[i] || !S[i].model) return Promise.resolve();
    if (!loading.has(i)) loading.set(i, installModel(i));
    return loading.get(i);
  }
  function prioritize(index) {
    if (selected === index) return;
    selected = index;
    clearTimeout(nearbyTimer);
    // Avoid starting multiple heavy GLTF decodes during a fast flick.
    nearbyTimer = setTimeout(async () => {
      await prepare(index);
      for (const next of [index+1,index-1]) {
        if (selected !== index || document.hidden) return;
        await prepare(next);
      }
    }, 100);
  }

  // Cache a studio view of each model for the moving row. Only the selected
  // suit needs live geometry for rotation. Keep the same lighting and scale.
  const span = MODEL_H * 1.14;
  const view = new THREE.OrthographicCamera(-span/2, span/2, span/2, -span/2, .1, 20);
  view.position.set(0, TOP + MODEL_H/2, 8.75);
  async function installModel(i) {
    const o = await loadSuit(S[i], i);
    if (!o.model) return;
    if (S[i].id !== 'doom') {
      const rt = new THREE.WebGLRenderTarget(448, 448, {type: THREE.HalfFloatType});
      const wasVisible = studio.visible;
      studio.visible = turntable.visible = false;
      scene.add(o.group);
      try {
        renderer.setRenderTarget(rt);
        renderer.render(scene, view);
      } finally {
        renderer.setRenderTarget(null);
        scene.remove(o.group);
        studio.visible = wasVisible;
        turntable.visible = true;
      }
      o.preview = new THREE.Mesh(new THREE.PlaneGeometry(span, span),
        new THREE.MeshBasicMaterial({map: rt.texture, transparent:true, depthWrite:false}));
      o.preview.position.y = view.position.y;
      o.group.add(o.preview);
    }
    const old = suits[i];
    turntable.remove(old.group, old.shade);
    old.group.children[0].geometry.dispose();
    old.group.children.forEach(mesh => mesh.material.dispose());
    old.shadows.forEach(mesh => { mesh.geometry.dispose(); mesh.material.dispose(); });
    tex[i].col.dispose();
    suits[i] = o;
    attachSuit(o,i);
    if (Math.abs(selected-i) <= 2) requestDraw();
  }
  // Where the feet are: opaque columns in the bottom few percent of the fitted image.
  // Returns shadow blobs [x, width, depth, opacity] in world units.
  function footprint(c, isModel) {
    const PW = SUIT_H * TW / TH;
    if (isModel || !c) return [[0, 2.2, 1.5, 0.34], [0, 1.0, 0.55, 0.6]];
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const y0 = Math.round(TH * 0.9), y1 = Math.round(TH * 0.99);
    const a = ctx.getImageData(0, y0, TW, y1 - y0).data, rows = y1 - y0;
    const col = new Float32Array(TW);
    for (let y = 0; y < rows; y++) for (let x = 0; x < TW; x++) if (a[(y * TW + x) * 4 + 3] > 110) col[x]++;
    // runs of "foot" columns, small gaps bridged
    const runs = []; let st = -1, gap = 0;
    for (let x = 0; x <= TW; x++) {
      const on = x < TW && col[x] > rows * 0.08;
      if (on) { if (st < 0) st = x; gap = 0; }
      else if (st >= 0 && (++gap > TW * 0.012 || x === TW)) { runs.push([st, x - gap]); st = -1; gap = 0; }
    }
    const feet = runs.filter(([s0, s1]) => s1 - s0 > TW * 0.015);
    if (!feet.length) return [[0, 2.2, 1.5, 0.34], [0, 1.0, 0.55, 0.6]];
    const wx = (px) => (px / TW - 0.5) * PW;
    const lo = wx(feet[0][0]), hi = wx(feet[feet.length - 1][1]);
    const blobs = [[(lo + hi) / 2, (hi - lo) * 1.7 + 0.7, 1.5, 0.34]];               // soft pool around both feet
    for (const [s0, s1] of feet) {
      const w = wx(s1) - wx(s0);
      blobs.push([(wx(s0) + wx(s1)) / 2, w * 1.7 + 0.16, 0.55, 0.7]);                  // dark contact under each foot
    }
    return blobs;
  }

  function attachSuit(o, i) {
    o.group.visible = false;
    // Floor shadow fitted to this suit's own feet (drawn before every suit, so it never covers one).
    o.shade = new THREE.Group(); o.shade.renderOrder = -1000;
    o.shadows = footprint(colours[i], o.model).map(([x, w, d, op]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), shadowMat(op));
      m.rotation.x = -Math.PI / 2; m.position.set(x, TOP + 0.002, -d * 0.18);   // centred a bit behind the feet (light from the front)
      m.userData.op = op; o.shade.add(m); return m;
    });
  }
  suits.forEach(attachSuit);

  let lastW = 0, lastH = 0;
  function resize() {
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h || (w === lastW && h === lastH)) return;
    lastW = w; lastH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Taller screens see a little more; keep the suit the same size on screen.
    camera.fov = 30 * Math.max(1, (h / w) / 2.16);
    camera.updateProjectionMatrix();
  }

  const accent = new THREE.Color(), tmp = new THREE.Color();
  const live = (t) => Math.min(1, t / 0.05) * Math.min(1, (1 - t) / 0.05);

  return {
    prepare,
    isModel: (i) => !!suits[i] && suits[i].model,
    update({ roomLight=1, i0, i1, t, rot, glow, mode, time, pos, vel = 0, bg = 'minimal' }) {
      resize();
      accent.setRGB(glow[0] / 255, glow[1] / 255, glow[2] / 255, THREE.SRGBColorSpace);

      // Carousel: the suit at the centre is full size; neighbours sit to the sides, smaller,
      // further back and turned slightly in. Scrolling slides the whole row (cover-flow).
      const centre = Math.round(Math.min(Math.max(pos, 0), suits.length - 1));
      prioritize(centre);
      const finale = S[centre].id === 'doom';
      studio.visible = true;
      podium.visible = finale;
      lighting.roomLight.value = finale ? roomLight : 1;
      const floorY = finale ? studioFloor : TOP;
      ground.position.y = floorY;
      backWall.position.y = floorY + 7;
      lighting.doom.value = finale;
      lighting.minimal.value = bg === 'minimal';
      const from = S[i0]._c1, to = S[i1]._c1;
      for (let channel = 0; channel < 3; channel++) {
        lighting.tint.value.setComponent(channel, (from[channel]*(1-t)+to[channel]*t)/255);
      }
      if (finale) {
        const offset = centre - pos;
        podium.position.set(CX * offset, 0, -CZ * Math.abs(offset));
        podium.scale.set(1 - CS * Math.abs(offset), 1, 1 - CS * Math.abs(offset));
      }
      suits.forEach((o, i) => {
        const d = i - pos, ad = Math.abs(d), sg = Math.sign(d);
        const vis = finale ? i === centre : S[i].id !== 'doom' && ad < 1.95;                                      // only previous, current and next
        // Detached models are skipped by Three's world-matrix traversal too.
        if (!vis) {
          if (o.group.parent) turntable.remove(o.group, o.shade);
          return;
        }
        if (!o.group.parent) turntable.add(o.group, o.shade);
        o.group.visible = o.shade.visible = true;
        const near = Math.min(ad, 1), far = Math.max(0, ad - 1);
        o.group.position.set(sg * (CX * near + CX2 * far), 0, -(CZ * near + CZ2 * far));
        o.group.scale.setScalar(1 - CS * near - CS2 * far);
        o.group.position.y = TOP * (1 - o.group.scale.y);          // keep the soles on the floor
        const lean = Math.max(-0.22, Math.min(0.22, -vel * 0.035));   // suits lean into the motion
        o.group.rotation.y = -sg * CR * near + lean;                // turned slightly toward the centre
        o.group.renderOrder = Math.round(-ad * 100);                // centre suit drawn last (on top)
        o.group.children[0].rotation.y = o.model && i === centre ? rot : 0;
        o.u.uMode.value = 1; o.u.uProg.value = 1; o.u.uLive.value = 0;
        o.u.uTime.value = time; o.u.uRot.value = 0; o.u.uGlow.value.copy(accent);
        o.u.uBlur.value = BLUR * CB * Math.min(ad, 1.5);            // a touch out of focus at the sides
        const fade = Math.min(1, Math.max(0, (1.95 - ad) / 0.75));  // the one after next fades out before it shows
        if (o.preview) {
          const liveModel = ad < .08 && Math.abs(vel) < 1.5;
          o.group.children[0].visible = liveModel;
          o.preview.visible = !liveModel;
          o.preview.material.opacity = fade;
        }
        o.u.uFade.value = fade;
        o.u.uRefl.value = bg === 'gradient' ? 0.3 : 0.2;            // reflection strength (a glossy floor)
        for (const m of o.shadows) m.material.opacity = m.userData.op * fade;
        o.shade.position.copy(o.group.position); o.shade.scale.copy(o.group.scale); o.shade.rotation.y = o.group.rotation.y;
      });

      // Display cases slide around the arc; the current suit's case is empty.
      for (const b of bays) {
        const d = b.k - pos, vis = Math.abs(d) < 5.5;
        b.g.visible = vis; if (!vis) continue;
        const a = d * STEP;
        b.g.position.set(R * Math.sin(a), 0, -R * Math.cos(a));
        b.g.rotation.y = -a;
        if (b.mini) b.mini.material.opacity = Math.min(1, Math.abs(d) * 1.4);
      }



      camera.position.set(0, 1.33, 8.75);
      camera.lookAt(LOOK);
      if (finale) {
        // Both textures meet at the projected wall base, including on tall screens.
        camera.updateMatrixWorld();
        lighting.seamY.value = .5 + .5 * seam.set(0, floorY, -setback).project(camera).y;
      }
      scene.fog.near = bg === 'gradient' ? 900 : 9; scene.fog.far = bg === 'gradient' ? 1000 : 17;
      renderer.render(scene, camera);   // (no post effects in use; keeps the canvas transparent)
    },
  };
}
