// ─────────────────────────────────────────────────────────────
//  SuitGL — renders the podium suit with WebGL.
//
//  • Each suit gets a depth map "inflated" from its silhouette (thick torso,
//    thinner limbs). The shader uses it to turn the suit in 3D (parallax) and
//    to light it: a key light, a moving specular sheen and a coloured rim.
//  • Transitions are a nanotech-style assembly: the new suit forms from the
//    feet up (dark nanites first, paint behind, helmet last), while the
//    old suit disintegrates just ahead of it.
// ─────────────────────────────────────────────────────────────
(function () {
  const TW = 1200, TH = 1500;  // colour texture size: full resolution of the cut-outs
  const DW = 128, DH = 160;    // depth map size

  const VS = `
    attribute vec2 p; varying vec2 vUv;
    void main() { vUv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

  const FS = `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D uColA, uDepA, uColB, uDepB;
    uniform float uT, uRot, uTime;
    uniform vec3 uAccent;
    uniform vec4 uFit;       // texture area inside the canvas: sx, sy, ox, oy
    uniform vec2 uDepTexel;
    const float D = .03;     // how "thick" the suit is, in texture widths (kept small: photos are flat)

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
      return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
    }
    float fbm(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return v; }

    // Where on the (rotated) suit surface does this screen pixel land?
    vec2 surf(sampler2D dep, vec2 uv, float s, float c) {
      float xs = uv.x - .5, x = xs / c;
      for (int i = 0; i < 8; i++) {
        float z = texture2D(dep, vec2(x + .5, uv.y)).r;
        x = mix(x, (xs - D * z * s) / c, .7);
      }
      return vec2(x + .5, uv.y);
    }

    vec4 suit(sampler2D col, sampler2D dep, vec2 uv, float s, float c) {
      vec2 p = surf(dep, uv, s, c);
      if (p.x < 0. || p.x > 1. || p.y < 0. || p.y > 1.) return vec4(0.);
      vec4 tc = texture2D(col, p);
      float a = smoothstep(.28, .9, tc.a);           // trims halo fringes from cut-outs
      if (a <= 0.) return vec4(0.);
      vec2 e = uDepTexel;
      float zx = texture2D(dep, p + vec2(e.x, 0.)).r - texture2D(dep, p - vec2(e.x, 0.)).r;
      float zy = texture2D(dep, p + vec2(0., e.y)).r - texture2D(dep, p - vec2(0., e.y)).r;
      vec3 n = normalize(vec3(-zx * D / (2. * e.x), -zy * D / (2.5 * e.y), 1.));
      n = vec3(n.x * c + n.z * s, n.y, -n.x * s + n.z * c);   // turn the normal with the suit
      vec3 L = normalize(vec3(-.45, .55, .75));
      float dif = max(dot(n, L), 0.);
      float spec = pow(max(dot(reflect(-L, n), vec3(0., 0., 1.)), 0.), 22.);
      float rim = pow(1. - clamp(n.z, 0., 1.), 2.4);
      vec3 rgb = tc.rgb;   // show the photo as it is: no relighting, no coloured rim on the outline
      return vec4(rgb, a);
    }

    void main() {
      vec2 uv = (vUv - uFit.zw) / uFit.xy;
      float s = sin(uRot), c = cos(uRot);

      // Nanotech suit-up: armour rises from the feet in liquid tongues, dark nanites
      // first, paint behind; the helmet closes last. (Suits fill 94% of the canvas, soles at 1.2%.)
      const float SOLE = .012, BODY = .94;
      float h01 = clamp((uv.y - SOLE) / BODY, 0., 1.);
      float tend = fbm(vec2(uv.x * 6., uv.y * 1.3 - uTime * .3)) - .5;
      float turb = fbm(uv * vec2(9., 11.) + vec2(0., uTime * .3)) - .5;
      float f = clamp(h01 * .88 + .06 + tend * .2 + turb * .08, 0., 1.);
      const float LAG = .15;
      float front = uT * (1.06 + LAG) - .03;
      float e = f - front;                              // < 0: new suit, > 0: old suit
      float live = smoothstep(0., .04, uT) * (1. - smoothstep(.96, 1., uT));
      float band = (1. - smoothstep(0., .022, abs(e))) * live;

      vec2 jit = (vec2(noise(uv * 70. + uTime * 4.), noise(uv * 70. - uTime * 4.)) - .5) * .008 * band;
      vec4 A = uT < .999 ? suit(uColA, uDepA, uv + jit, s, c) : vec4(0.);
      vec4 B = uT > .001 ? suit(uColB, uDepB, uv + jit, s, c) : vec4(0.);
      float presence = max(A.a, B.a);

      float aA = A.a * smoothstep(0., .012, e);
      if (uT <= .001) aA = A.a;
      float aB = B.a * (1. - smoothstep(-.012, 0., e));
      if (uT >= .999) aB = B.a;

      // Dark gunmetal nanites with hex scales: leading layer of the new suit, thin rim on the old.
      vec2 hp = vec2(uv.x * .8, uv.y) * 150.;
      vec2 hs = vec2(1., 1.7320508);
      vec2 ha = mod(hp, hs) - hs * .5, hb = mod(hp - hs * .5, hs) - hs * .5;
      vec2 hg = dot(ha, ha) < dot(hb, hb) ? ha : hb;
      float hEdge = smoothstep(.38, .48, max(abs(hg.x), dot(abs(hg), vec2(.5, .8660254))));
      float hCell = hash(floor(hp - hg));
      vec3 nano = vec3(.07, .075, .085) * (.7 + hCell * .6) + vec3(.14, .15, .17) * hEdge;
      float L = max(dot(normalize(vec3(-.45, .55, .75)), vec3(0., 0., 1.)), 0.);
      nano *= .8 + .5 * L;
      float nB = smoothstep(-LAG, -LAG * .3, e) * live;
      float nA = (1. - smoothstep(0., .05, e)) * live;
      vec3 colB = mix(B.rgb, nano, nB), colA = mix(A.rgb, nano, nA);

      vec3 rgb = colA * aA + colB * aB;
      float alpha = aA + aB;

      // Silvery leading edge and a few sparks.
      float g = band * presence;
      float spark = step(.965, hash(floor(hp - hg) + floor(uTime * 18.))) * (1. - smoothstep(0., .06, abs(e))) * live * presence;
      rgb += mix(vec3(.85, .93, 1.), uAccent, .35) * g * .75 + vec3(.8, .92, 1.) * spark * 1.1;
      alpha = clamp(max(alpha, g * .85), 0., 1.);
      gl_FragColor = vec4(rgb, alpha);
    }`;

  function compile(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src); gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
    return sh;
  }

  // Draw the image into a TW×TH canvas: contained, bottom-aligned (feet on the floor).
  function colourCanvas(img) {
    const c = document.createElement('canvas'); c.width = TW; c.height = TH;
    const w = img.naturalWidth || TW, h = img.naturalHeight || TH;
    const k = Math.min(TW / w, TH / h);
    c.getContext('2d').drawImage(img, (TW - w * k) / 2, TH - h * k, w * k, h * k);
    return c;
  }

  // "Inflate" the silhouette: distance to the edge → rounded depth. Rows are flipped for GL.
  function depthMap(colour) {
    const c = document.createElement('canvas'); c.width = DW; c.height = DH;
    const x2 = c.getContext('2d'); x2.drawImage(colour, 0, 0, DW, DH);
    const px = x2.getImageData(0, 0, DW, DH).data, N = DW * DH;
    let d = new Float32Array(N);
    for (let i = 0; i < N; i++) d[i] = px[i * 4 + 3] > 110 ? 1e6 : 0;
    const R2 = Math.SQRT2;
    for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
      const i = y * DW + x; if (!d[i]) continue;
      let v = d[i];
      v = Math.min(v, x > 0 ? d[i - 1] + 1 : 1, y > 0 ? d[i - DW] + 1 : 1);
      if (y > 0) v = Math.min(v, x > 0 ? d[i - DW - 1] + R2 : 1, x < DW - 1 ? d[i - DW + 1] + R2 : 1);
      d[i] = v;
    }
    for (let y = DH - 1; y >= 0; y--) for (let x = DW - 1; x >= 0; x--) {
      const i = y * DW + x; if (!d[i]) continue;
      let v = d[i];
      v = Math.min(v, x < DW - 1 ? d[i + 1] + 1 : 1, y < DH - 1 ? d[i + DW] + 1 : 1);
      if (y < DH - 1) v = Math.min(v, x < DW - 1 ? d[i + DW + 1] + R2 : 1, x > 0 ? d[i + DW - 1] + R2 : 1);
      d[i] = v;
    }
    let max = 1; for (let i = 0; i < N; i++) if (d[i] > max) max = d[i];
    for (let i = 0; i < N; i++) d[i] = Math.pow(d[i] / max, 0.55);
    // Soften so the surface is smooth (two 3×3 box blurs).
    for (let pass = 0; pass < 2; pass++) {
      const o = new Float32Array(N);
      for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
        let sum = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < DW && yy < DH) { sum += d[yy * DW + xx]; n++; }
        }
        o[y * DW + x] = sum / n;
      }
      d = o;
    }
    const out = new Uint8Array(N);
    for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) out[(DH - 1 - y) * DW + x] = Math.round(d[y * DW + x] * 255);
    return out;
  }

  window.SuitGL = {
    create(canvas, imgs) {
      const gl = canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false });
      if (!gl) return null;
      let prog;
      try {
        prog = gl.createProgram();
        gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
        gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      } catch (err) { console.warn('SuitGL disabled:', err); return null; }
      gl.useProgram(prog);

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'p');
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      const U = {};
      ['uColA', 'uDepA', 'uColB', 'uDepB', 'uT', 'uRot', 'uTime', 'uAccent', 'uFit', 'uDepTexel']
        .forEach((n) => (U[n] = gl.getUniformLocation(prog, n)));
      gl.uniform1i(U.uColA, 0); gl.uniform1i(U.uDepA, 1); gl.uniform1i(U.uColB, 2); gl.uniform1i(U.uDepB, 3);
      gl.uniform2f(U.uDepTexel, 1 / DW, 1 / DH);

      function tex(setup) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        setup();
        return t;
      }
      const colours = window.SuitGrade ? window.SuitGrade.fitAll(imgs, TW, TH) : imgs.map(colourCanvas);
      if (window.SuitGrade) window.SuitGrade.normalizeAll(colours);
      const suits = colours.map((colour) => {
        const depth = depthMap(colour);
        const col = tex(() => {
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, colour);
        });
        const dep = tex(() => {
          gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, DW, DH, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, depth);
        });
        return { col, dep };
      });

      function bind(unit, t) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }

      return {
        draw(i0, i1, t, rot, accent, timeSec) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
          if (!w || !h) return;
          if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
          gl.viewport(0, 0, w, h);
          gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
          // Contain the 4:5 texture in the canvas, bottom-aligned.
          const ta = TW / TH, ca = w / h;
          if (ca > ta) gl.uniform4f(U.uFit, ta / ca, 1, (1 - ta / ca) / 2, 0);
          else gl.uniform4f(U.uFit, 1, ca / ta, 0, 0);
          bind(0, suits[i0].col); bind(1, suits[i0].dep);
          bind(2, suits[i1].col); bind(3, suits[i1].dep);
          gl.uniform1f(U.uT, t); gl.uniform1f(U.uRot, rot); gl.uniform1f(U.uTime, timeSec);
          gl.uniform3f(U.uAccent, accent[0] / 255, accent[1] / 255, accent[2] / 255);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        },
      };
    },
  };
})();
