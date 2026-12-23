/* Orthographic relief for the Mount Healy explorer. The graticule, pin and
   hit test use the same camera as the mesh. Coordinates are metres east,
   south and above sea level, with the site centre at (0, 0). */
'use strict';

function createRelief(canvas, { size: n, spacing }, heights) {
  const half = ((n - 1) * spacing) / 2;
  const pitch = (28 * Math.PI) / 180;
  const rise = Math.sin(pitch);
  const run = Math.cos(pitch);
  const exaggeration = 2.15;
  const base = 260;

  const vertices = new Float32Array(n * n * 5);
  const triangles = new Uint16Array((n - 1) ** 2 * 6);
  let count = 0;
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const i = row * n + col;
      const w = col ? i - 1 : i;
      const e = col < n - 1 ? i + 1 : i;
      const a = row ? i - n : i;
      const b = row < n - 1 ? i + n : i;
      vertices.set(
        [
          col * spacing - half,
          row * spacing - half,
          heights[i],
          ((heights[w] - heights[e]) * exaggeration) / ((e - w) * spacing),
          ((heights[a] - heights[b]) * exaggeration * n) / ((b - a) * spacing)
        ],
        i * 5
      );
      if (col === n - 1 || row === n - 1) continue;
      triangles.set([i, i + 1, i + n, i + 1, i + n + 1, i + n], count);
      count += 6;
    }
  }

  function camera(width, height, degrees, zoom, focus) {
    const angle = (degrees * Math.PI) / 180;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const headroom = Math.min(58, height * 0.17);
    const scale = Math.min(width / 11600, (height - headroom - 10) / 7800);
    const view = {
      width,
      height,
      c,
      s,
      scale: scale * zoom,
      x: width / 2,
      y: (height + headroom) / 2 + 1130 * scale,
      bearing: Math.atan2(s, c * rise),
      project(x, y, z = base) {
        const down = (x * s + y * c) * rise - (z - base) * exaggeration * run;
        return [this.x + (x * c - y * s) * this.scale, this.y + down * this.scale];
      },
      point(i) {
        return this.project(vertices[5 * i], vertices[5 * i + 1], heights[i]);
      }
    };
    // Anchor zoom at the selected point. It stays put as the view expands.
    const [px, py] = view.point(focus);
    view.x -= (px - view.x) * (1 - 1 / zoom);
    view.y -= (py - view.y) * (1 - 1 / zoom);
    return view;
  }

  const x = new Float64Array(n * n);
  const y = new Float64Array(n * n);

  function projectMesh(view, ratio) {
    const { c, s } = view;
    for (let i = 0; i < n * n; i++) {
      const east = vertices[5 * i];
      const south = vertices[5 * i + 1];
      x[i] = (view.x + view.scale * (east * c - south * s)) * ratio;
      y[i] = (view.y + view.scale * ((east * s + south * c) * rise - (heights[i] - base) * exaggeration * run)) * ratio;
    }
  }

  // Interpolate the grid coordinates within each pair of triangles. Round
  // each axis separately to match the texture's nearest-neighbour sampling.
  function cell(k, u, v) {
    const origin = triangles[k];
    if (k % 6 === 0) return origin + Math.round(u) + n * Math.round(v);
    return origin - (v > 0.5 ? 1 : 0) + n * Math.round(u + v);
  }

  // Several faces can cover the same screen pixel. In this orthographic
  // view the one with the highest interpolated elevation is in front.
  function pick(view, px, py) {
    projectMesh(view, 1);
    let result = null;
    let front = -Infinity;
    for (let k = 0; k < count; k += 3) {
      const a = triangles[k];
      const b = triangles[k + 1];
      const d = triangles[k + 2];
      if (
        px < Math.min(x[a], x[b], x[d]) ||
        px > Math.max(x[a], x[b], x[d]) ||
        py < Math.min(y[a], y[b], y[d]) ||
        py > Math.max(y[a], y[b], y[d])
      ) {
        continue;
      }
      const bx = x[b] - x[a];
      const by = y[b] - y[a];
      const dx = x[d] - x[a];
      const dy = y[d] - y[a];
      const det = bx * dy - by * dx;
      if (Math.abs(det) < 1e-10) continue;
      const u = ((px - x[a]) * dy - (py - y[a]) * dx) / det;
      const v = ((py - y[a]) * bx - (px - x[a]) * by) / det;
      if (u < -1e-9 || v < -1e-9 || u + v > 1 + 1e-9) continue;
      const z = heights[a] * (1 - u - v) + heights[b] * u + heights[d] * v;
      if (z <= front) continue;
      front = z;
      result = cell(k, u, v);
    }
    return result;
  }

  const vertex = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 position;
    layout(location=1) in vec2 gradient;
    uniform vec2 rotation;
    uniform vec2 centre;
    uniform vec2 scale;
    uniform vec3 camera;
    out vec3 world;
    out vec3 normal;
    void main() {
      vec2 across = vec2(rotation.x, -rotation.y);
      vec2 toward = rotation.yx;
      float depth = dot(position.xy, toward);
      float z = (position.z - ${base}.) * camera.z;
      vec2 offset = vec2(dot(position.xy, across), depth * camera.x - z * camera.y);
      gl_Position = vec4(centre + offset * scale, -(depth * camera.y + z * camera.x) / 10000., 1.);
      world = position;
      normal = vec3(dot(gradient, across), dot(gradient, toward), 1.);
    }`;

  const fragment = `#version 300 es
    precision highp float;
    in vec3 world;
    in vec3 normal;
    out vec4 pixel;
    uniform highp sampler2D field;
    uniform vec3 lowColour, midColour, highColour, ink, paper;
    uniform float dpr, lines, elevation;
    uniform vec2 bounds;

    float lineAt(float z, float interval, float thickness) {
      float distance = abs(fract(z / interval - .5) - .5) * interval;
      float width = max(fwidth(z), .001);
      float edge = thickness * dpr * .5;
      return (1. - smoothstep(max(0., edge - .44), edge + .53, distance / width))
        * smoothstep(.48, 1.85, interval / width);
    }
    float noise(vec2 p) {
      vec3 v = fract(vec3(p.xyx) * .1031);
      v += dot(v, v.yzx + 33.33);
      return fract((v.x + v.y) * v.z);
    }
    void main() {
      vec2 uv = world.xy / ${n * spacing}. + .5;
      vec2 samplePair = texture(field, uv).rg;
      float t = mix(samplePair.r,
        (world.z - bounds.x) / (bounds.y - bounds.x), elevation);
      vec3 colour = mix(mix(lowColour, midColour, clamp(2. * t, 0., 1.)),
                        highColour, clamp(2. * t - 1., 0., 1.));
      float sun = dot(normalize(normal), normalize(vec3(-1., -.28, .77)));
      float shade = clamp(.65 - sun * .77, .02, .95);
      float xy = max(lineAt(world.x, 80., .53), lineAt(world.y, 80., .53));
      float contour = lineAt(world.z, 25., .68);
      float major = lineAt(world.z, 125., .86);
      float border = lineAt(max(abs(world.x),abs(world.y)) - ${half}., 16000., 1.8);
      float dust = noise(gl_FragCoord.xy) - .5;
      float etched = shade * .52 + contour * .62 + major * .18 + xy * .06 + dust * .25;
      float intensity = mix(shade * .68 + dust * .07, etched, lines);
      intensity *= mix(.64, 1., elevation);
      intensity = mix(intensity, .9, border * .85);
      // Only the east and south edges of the current DEM pixel own a line.
      vec2 cell = uv * ${n}.;
      vec2 gap = (1. - fract(cell)) / max(fwidth(cell), vec2(.001));
      vec2 edges = vec2(mod(samplePair.g, 2.), floor(samplePair.g / 2.));
      vec2 stroke = edges * (1. - smoothstep(.0, 1.3 * dpr, gap));
      intensity = mix(intensity, .98, max(stroke.x, stroke.y));
      if (t < 0.) {
        // The source contains genuine gaps. Preserve them on the map.
        float hatch = step(.72, fract((gl_FragCoord.x + gl_FragCoord.y) / (6. * dpr)));
        colour = paper;
        intensity = hatch * .44;
      }
      pixel = vec4(mix(colour, ink, clamp(intensity, 0., 1.)), 1.);
    }`;

  function graphics(gl) {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment]
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);

    const uniform = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const { name } = gl.getActiveUniform(program, i);
      uniform[name] = gl.getUniformLocation(program, name);
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, triangles, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    gl.enable(gl.DEPTH_TEST);

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.uniform3f(uniform.camera, rise, run, exaggeration);
    let lastField;

    return (view, style, ratio) => {
      const { width, height, x, y, scale, c, s } = view;
      const { field, palette, bounds, elevation, lines, ink, paper } = style;
      if (lastField !== field) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, n, n, 0, gl.RG, gl.FLOAT, field);
        lastField = field;
      }

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uniform.rotation, c, s);
      gl.uniform2f(uniform.centre, (x * 2) / width - 1, 1 - (y * 2) / height);
      gl.uniform2f(uniform.scale, (scale * 2) / width, (-scale * 2) / height);
      gl.uniform1f(uniform.dpr, ratio);
      gl.uniform1f(uniform.lines, lines ? 1 : 0);
      gl.uniform1f(uniform.elevation, elevation ? 1 : 0);
      gl.uniform2fv(uniform.bounds, bounds);
      gl.uniform3fv(uniform.ink, ink);
      gl.uniform3fv(uniform.paper, paper);
      gl.uniform3fv(uniform.lowColour, palette[0]);
      gl.uniform3fv(uniform.midColour, palette[1]);
      gl.uniform3fv(uniform.highColour, palette[2]);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
    };
  }

  // A smaller software rasteriser keeps the same map, controls and sample
  // positions usable when WebGL is unavailable or its context is lost.
  function software(surface) {
    const ctx = surface.getContext('2d');
    const light = new Float32Array(n * n);
    let buffer, depth;

    return (view, style, ratio) => {
      const { width, height } = surface;
      if (buffer?.width !== width || buffer.height !== height) {
        buffer = ctx.createImageData(width, height);
        depth = new Float32Array(width * height);
      }
      const { data } = buffer;
      const { field, palette, ink, paper, lines, elevation } = style;
      depth.fill(0);
      data.fill(0);
      projectMesh(view, ratio);

      const { c, s } = view;
      for (let i = 0; i < n * n; i++) {
        const j = 5 * i;
        const a = vertices[j + 3];
        const b = vertices[j + 4];
        const sun = (-a * c + b * s - 0.28 * (a * s + b * c) + 0.77) / Math.sqrt(1 + a * a + b * b);
        light[i] = Math.min(0.95, Math.max(0.02, 0.65 - 0.596 * sun));
      }

      for (let k = 0; k < count; k += 3) {
        const a = triangles[k];
        const b = triangles[k + 1];
        const d = triangles[k + 2];
        const bx = x[b] - x[a];
        const by = y[b] - y[a];
        const dx = x[d] - x[a];
        const dy = y[d] - y[a];
        const det = bx * dy - by * dx;
        if (Math.abs(det) < 0.0001) continue;

        const minX = Math.max(0, Math.floor(Math.min(x[a], x[b], x[d])));
        const minY = Math.max(0, Math.floor(Math.min(y[a], y[b], y[d])));
        const maxX = Math.min(width - 1, Math.ceil(Math.max(x[a], x[b], x[d])));
        const maxY = Math.min(height - 1, Math.ceil(Math.max(y[a], y[b], y[d])));
        const dzB = heights[b] - heights[a];
        const dzD = heights[d] - heights[a];
        const slope = Math.hypot(dzB * dy - dzD * by, dzD * bx - dzB * dx) / Math.abs(det);

        for (let py = minY; py <= maxY; py++) {
          for (let px = minX; px <= maxX; px++) {
            const u = ((px - x[a]) * dy - (py - y[a]) * dx) / det;
            const v = ((py - y[a]) * bx - (px - x[a]) * by) / det;
            const w = 1 - u - v;
            if (Math.min(u, v, w) < -0.0001) continue;
            const id = py * width + px;
            const z = heights[a] + dzB * u + dzD * v;
            if (z < depth[id]) continue;
            depth[id] = z;

            const nearest = cell(k, u, v);
            const t = field[2 * nearest];
            const start = t < 0.5 ? 0 : 1;
            const f = t * 2 - start;
            const shade = light[a] * w + light[b] * u + light[d] * v;
            const dist = Math.abs(z - Math.round(z / 25) * 25);
            const line =
              lines && slope < 30 ? Math.max(0, Math.min(1, 0.47 + 0.35 * ratio - dist / (slope + 0.01))) : 0;
            let amount = Math.min(1, (shade * (lines ? 0.52 : 0.68) + line * 0.7) * (elevation ? 1 : 0.64));

            const edges = field[2 * nearest + 1];
            if (edges) {
              const east = (a % n) * w + (b % n) * u + (d % n) * v;
              const south = Math.floor(a / n) * w + Math.floor(b / n) * u + Math.floor(d / n) * v;
              const width = 0.92 / (view.scale * spacing);
              if (
                (edges & 1 && (nearest % n) + 0.5 - east < width) ||
                (edges & 2 && Math.floor(nearest / n) + 0.5 - south < width / rise)
              ) {
                amount = 0.9;
              }
            }
            if (t < 0) amount = (px + py) % (6 * ratio) < ratio ? 0.44 : 0;

            for (let j = 0; j < 3; j++) {
              const colour = t < 0 ? paper[j] : palette[start][j] * (1 - f) + palette[start + 1][j] * f;
              data[id * 4 + j] = 255 * (colour * (1 - amount) + ink[j] * amount);
            }
            data[id * 4 + 3] = 255;
          }
        }
      }

      ctx.putImageData(buffer, 0, 0);
    };
  }

  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' });
  let surface = canvas;
  let render;

  function initialise() {
    if (gl && !gl.isContextLost()) {
      try {
        render = graphics(gl);
        if (surface !== canvas) surface.remove();
        surface = canvas;
        canvas.style.opacity = '';
        return;
      } catch {
        /* Continue with the same terrain in software. */
      }
    }
    if (gl && surface === canvas) {
      surface = document.createElement('canvas');
      surface.setAttribute('aria-hidden', 'true');
      surface.style.pointerEvents = 'none';
      canvas.after(surface);
      canvas.style.opacity = 0;
    }
    render = software(surface);
  }

  initialise();

  function draw(view, style, moving) {
    const accelerated = gl && surface === canvas;
    const density = accelerated ? Math.max(2, devicePixelRatio) : moving ? 1 : 1.7;
    const ratio = Math.min(density, 3, 2680 / view.width, 2240 / view.height);
    const width = Math.round(view.width * ratio);
    const height = Math.round(view.height * ratio);
    if (surface.width !== width || surface.height !== height) {
      surface.width = width;
      surface.height = height;
    }
    render(view, style, ratio);
  }

  return { camera, draw, pick, initialise };
}
