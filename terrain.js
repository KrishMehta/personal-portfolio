/* A small orthographic terrain renderer. GPU work stops between interactions. */
(() => {
  'use strict';

  const figure = document.querySelector('.terrain');
  const canvas = figure.querySelector('canvas');
  const reset = figure.querySelector('.reset');
  const graphic = figure.querySelector('.landscape');
  const home = figure.parentElement;
  const atlas = document.getElementById('atlas');
  const expand = figure.querySelector('.enlarge');
  const spin = atlas?.querySelector('.spin');
  const contours = atlas?.querySelector('.lines');
  const zoom = atlas?.querySelector('.zoom-atlas');
  const stage = atlas?.querySelector('.atlas-stage');
  const surface = atlas?.querySelector('.atlas-surface');
  const compass = atlas?.querySelector('.compass');
  const north = atlas?.querySelector('.bearing');
  if (typeof matterhornGrid === 'undefined') return;
  const { n, height, spacing } = matterhornGrid;
  const start = 319;
  let angle = start;
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    depth: true,
    powerPreference: 'low-power'
  });
  if (!gl) return;

  const vertex = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 vertex;
    layout(location=1) in vec3 normal;
    out vec3 world;
    out vec3 lightingNormal;
    uniform vec2 rot;
    uniform float top;
    void main() {
      world = vertex;
      vec2 across = vec2(rot.x, -rot.y);
      vec2 toward = vec2(rot.y, rot.x);
      float x = dot(vertex.xy, across);
      float depth = dot(vertex.xy, toward);
      float pitch = radians(23.);
      float z = (vertex.z - top) * 1.32;
      float down = depth * sin(pitch) - z * cos(pitch);
      gl_Position=vec4(x/3575., .775-down/2340., -(depth*cos(pitch)+z*sin(pitch))/6800.,1.);
      lightingNormal=vec3(1.32*dot(normal.xy, across),1.32*dot(normal.xy,toward),normal.z);
    }`;
  const fragment = `#version 300 es
    precision highp float;
    in vec3 world;
    in vec3 lightingNormal;
    out vec4 pixel;
    uniform float dpr;
    uniform float showLines;
    uniform vec3 ink;
    uniform vec3 paper;

    float lineAt(float z, float interval, float thickness) {
      float d = abs(fract(z/interval - 0.5) - 0.5) * interval;
      float pixelWidth = max(fwidth(z), 0.001);
      float halfWidth = thickness * dpr * .5;
      float mask = 1. - smoothstep(max(0., halfWidth - .44), halfWidth + .53, d / pixelWidth);
      return mask * smoothstep(.48, 1.85, interval / pixelWidth);
    }
    float noise(vec2 p) {
      vec3 p3=fract(vec3(p.xyx)*.1031);
      p3 += dot(p3,p3.yzx+33.33);
      return fract((p3.x+p3.y)*p3.z);
    }
    void main() {
      vec3 N = normalize(lightingNormal);
      float sun = dot(N, normalize(vec3(-1.0,-.28,.77)));
      float shade = clamp(.65-sun*.77, .02, .95);
      float xy = max(lineAt(world.x,50.,.53),lineAt(world.y,50.,.53));
      float h = lineAt(world.z,25.,.62);
      float H = lineAt(world.z,125.,.78);
      float outline = lineAt(max(abs(world.x),abs(world.y)) - 2400., 10000.,1.8);
      float dust = noise(gl_FragCoord.xy);
      float etched = shade*.61 + .012 + h*.68 + H*.15 + xy*.060 + (dust-.5)*.28;
      float relief = shade*.9 + .015 + (dust-.5)*.068;
      float amount = mix(relief, etched, showLines);
      amount = mix(amount, .88, outline*.85);
      pixel = vec4(mix(paper,ink,clamp(amount,0.,1.)),1.);
    }`;

  function makeProgram() {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment]
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader));
      }
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    return program;
  }

  const vertices = new Float32Array(n * n * 6);
  const indices = new Uint16Array((n - 1) * (n - 1) * 6);
  const mid = (n - 1) / 2;
  let count = 0;

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const p = j * n + i;
      const west = i === 0 ? p : p - 1;
      const east = i === n - 1 ? p : p + 1;
      const north = j === 0 ? p : p - n;
      const south = j === n - 1 ? p : p + n;
      vertices.set(
        [
          (i - mid) * spacing,
          (j - mid) * spacing,
          height[p],
          (height[west] - height[east]) / ((east - west) * spacing),
          ((height[north] - height[south]) * n) / ((south - north) * spacing),
          1
        ],
        p * 6
      );
      if (i < n - 1 && j < n - 1) {
        indices.set([p, p + 1, p + n, p + 1, p + n, p + n + 1], count);
        count += 6;
      }
    }
  }

  let rotation, ink, paper, ratio, lines;

  function initialise() {
    const program = makeProgram();
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);
    const uniform = name => gl.getUniformLocation(program, name);
    rotation = uniform('rot');
    gl.uniform1f(uniform('top'), height[mid * n + mid]);
    ink = uniform('ink');
    paper = uniform('paper');
    ratio = uniform('dpr');
    lines = uniform('showLines');
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  try {
    initialise();
  } catch {
    return;
  } // Leave the static rendering in place if shaders are unavailable.

  // Put the lattice and its projection lines underneath the surface.
  const grid = figure.querySelector('.grid');
  const topElevation = height[mid * n + mid];
  const corners = [0, n - 1, n * n - 1, n * (n - 1)];
  const ground = grid?.firstElementChild;
  const guides = grid?.lastElementChild;
  let lastBearing;

  function lattice(radians) {
    if (!grid || lastBearing === radians) return;
    lastBearing = radians;
    const pitch = (23 * Math.PI) / 180;
    const c = Math.cos(radians);
    const s = Math.sin(radians);

    function project(x, y, z = 2110) {
      const across = x * c - y * s;
      const offset = (x * s + y * c) * Math.sin(pitch) + (topElevation - z) * 1.32 * Math.cos(pitch);
      return (357.5 + across / 10).toFixed(1) + ',' + (52.65 + offset / 10).toFixed(1);
    }

    let lines = '';
    let posts = '';
    for (let d = -2400; d <= 2400; d += 400) {
      lines += 'M' + project(-2400, d) + 'L' + project(2400, d);
      lines += 'M' + project(d, -2400) + 'L' + project(d, 2400);
    }
    corners.forEach(i => {
      const [x, y] = [vertices[6 * i], vertices[6 * i + 1]];
      posts += 'M' + project(x, y) + 'L' + project(x, y, height[i]);
    });
    ground.setAttribute('d', lines);
    guides.setAttribute('d', posts);
  }

  let drawHandle = 0;
  let spinning = false;
  let previous = 0;

  function draw() {
    drawHandle = 0;
    const large = atlas?.open;
    if (spinning && large) {
      const now = performance.now();
      angle += Math.min(75, now - previous) * 0.012;
      previous = now;
    }

    const radians = (angle * Math.PI) / 180;
    const width = graphic.clientWidth;
    const magnification = large && atlas.hasAttribute('data-zoomed') ? 1.65 : 1;
    const scale = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
    const res = Math.min(large ? 2880 : 2048, Math.round(width * magnification * scale));
    if (res === 0 || gl.isContextLost()) return;
    if (canvas.width !== res) {
      canvas.width = res;
      canvas.height = Math.round((res * 468) / 715);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    gl.uniform2f(rotation, Math.cos(radians), Math.sin(radians));
    gl.uniform1f(ratio, res / (large ? 835 : 620));
    gl.uniform1f(lines, !large || contours.getAttribute('aria-pressed') === 'true' ? 1 : 0);
    const dark = document.documentElement.dataset.theme === 'dark';
    if (dark) {
      gl.uniform3f(ink, 0.79, 0.92, 0.83);
      gl.uniform3f(paper, 0.066, 0.134, 0.118);
    } else {
      gl.uniform3f(ink, 0.028, 0.179, 0.142);
      gl.uniform3f(paper, 0.98, 0.98, 0.946);
    }
    lattice(radians);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);

    const degrees = ((Math.round(angle - start) % 360) + 360) % 360;
    if (canvas.getAttribute('aria-valuenow') !== String(degrees)) {
      canvas.setAttribute('aria-valuenow', String(degrees));
      canvas.setAttribute('aria-valuetext', degrees + ' degrees');
      reset.hidden = degrees === 0;
    }
    if (large) {
      // North projected onto the screen at the same pitch as the surface.
      const heading = Math.atan2(Math.sin(radians), Math.cos(radians) * Math.sin((23 * Math.PI) / 180));
      compass.style.transform = 'rotate(' + heading + 'rad)';
      north.style.transform = 'translate(' + 33 * Math.sin(heading) + 'px,' + -33 * Math.cos(heading) + 'px)';
    }
    figure.classList.add('ready');
    if (spinning && large) update(angle);
  }

  function update(next) {
    angle = next;
    if (!drawHandle) drawHandle = requestAnimationFrame(draw);
  }

  function setSpin(on) {
    if (!spin || spinning === on) return;
    spinning = on;
    previous = performance.now();
    spin.querySelector('span').textContent = on ? 'Pause' : 'Auto-rotate';
    spin.querySelector('use').setAttribute('href', on ? '#i-pause' : '#i-play');
    if (on) update(angle);
  }

  function setZoom(closer) {
    atlas.toggleAttribute('data-zoomed', closer);
    const label = closer ? 'Zoom out' : 'Zoom in';
    zoom.setAttribute('aria-label', label);
    zoom.title = label;
    zoom.querySelector('use').setAttribute('href', closer ? '#i-zoom-out' : '#i-zoom-in');
    update(angle);
  }

  function resetMountain() {
    setSpin(false);
    if (atlas?.open) {
      setZoom(false);
      contours.setAttribute('aria-pressed', 'true');
    }
    update(start);
  }

  // Share one WebGL surface between the page and the enlarged view.
  if (atlas && expand && typeof atlas.showModal === 'function') {
    expand.hidden = false;
    expand.addEventListener('click', () => {
      atlas.showModal();
      // Keep the opener in the document so native dialog focus restoration works.
      surface.append(graphic);
      canvas.setAttribute('aria-describedby', 'atlas-guide');
      contours.setAttribute('aria-pressed', 'true');
      setZoom(stage.clientHeight > stage.clientWidth * 1.14);
      canvas.focus({ preventScroll: true });
    });
    atlas.querySelector('.exit-atlas').addEventListener('click', () => atlas.close());
    atlas.addEventListener('close', () => {
      setSpin(false);
      figure.prepend(graphic);
      canvas.setAttribute('aria-describedby', 'controls');
      update(angle);
      if (figure.classList.contains('ready')) {
        if (document.activeElement !== expand) expand.focus({ preventScroll: true });
      } else {
        home.tabIndex = -1;
        home.focus({ preventScroll: true });
      }
    });

    zoom.addEventListener('click', () => setZoom(!atlas.hasAttribute('data-zoomed')));
    atlas.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (['+', '=', '-'].includes(event.key)) {
        event.preventDefault();
        setZoom(event.key !== '-');
      }
    });
    spin.addEventListener('click', () => setSpin(!spinning));
    contours.addEventListener('click', () => {
      contours.setAttribute('aria-pressed', String(contours.getAttribute('aria-pressed') !== 'true'));
      update(angle);
    });
    atlas.querySelector('.home-view').addEventListener('click', resetMountain);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) setSpin(false);
    });
  }

  let drag = null;
  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary) {
      if (drag) drag.moved = true;
      return;
    }
    if (event.button !== 0) return;
    setSpin(false);
    canvas.setPointerCapture(event.pointerId);
    drag = { x: event.clientX, y: event.clientY, angle, moved: false, id: event.pointerId };
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 4) drag.moved = true;
    if (drag.moved && (atlas?.open || Math.abs(event.clientX - drag.x) >= Math.abs(event.clientY - drag.y))) {
      update(drag.angle + ((event.clientX - drag.x) * 240) / canvas.clientWidth);
    }
  });
  canvas.addEventListener('pointerup', event => {
    if (event.pointerId !== drag?.id || drag.moved) return;
    const rect = canvas.getBoundingClientRect();
    update(angle + (event.clientX < rect.left + rect.width / 2 ? -30 : 30));
  });
  canvas.addEventListener('lostpointercapture', () => {
    drag = null;
    canvas.classList.remove('dragging');
  });

  canvas.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Home') {
      event.preventDefault();
      resetMountain();
      return;
    }
    const step = event.shiftKey ? 45 : 10;
    const keys = {
      ArrowRight: angle + step,
      ArrowUp: angle + step,
      ArrowLeft: angle - step,
      ArrowDown: angle - step,
      PageUp: angle + 45,
      PageDown: angle - 45,
      End: start + 359
    };
    if (Object.hasOwn(keys, event.key)) {
      event.preventDefault();
      setSpin(false);
      update(keys[event.key]);
    }
  });
  reset.addEventListener('click', () => {
    resetMountain();
    canvas.focus({ preventScroll: true });
  });

  new ResizeObserver(() => update(angle)).observe(graphic);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    setSpin(false);
    drag = null;
    canvas.classList.remove('dragging');
    if (atlas?.open) atlas.close();
    lattice((start * Math.PI) / 180);
    figure.classList.remove('ready');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    try {
      initialise();
    } catch {
      return;
    }
    update(angle);
  });
  new MutationObserver(() => update(angle)).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme']
  });
  draw();
})();
