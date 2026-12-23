/* One simulated hectare. Use the model's plot heights and stem coordinates,
   with illustrative crowns. Draw back to front in the relief's orientation. */
'use strict';

function createForest(canvas, stand) {
  const ctx = canvas.getContext('2d');
  const { step, side, elevation } = stand;
  const half = (step * side) / 2;
  const base = Math.min(...elevation) - 1.7;
  const rise = 0.485;
  const run = Math.sqrt(1 - rise * rise);

  const names = {
    ALSP: 'Alder',
    BESP: 'Birch',
    LALA: 'Tamarack',
    PIGL: 'White spruce',
    PIMA: 'Black spruce',
    SASP: 'Willow'
  };
  const name = tree => names[stand.species[tree[4]]];
  const ground = (x, y) =>
    elevation[Math.min(side - 1, Math.floor(y / step)) * side + Math.min(side - 1, Math.floor(x / step))];

  const levels = [];
  // Average only for drawing the corners between the 10 m plots.
  for (let j = 0; j <= side; j++) {
    for (let i = 0; i <= side; i++) {
      let sum = 0;
      let count = 0;
      for (const a of [j - 1, j]) {
        for (const b of [i - 1, i]) {
          if (a < 0 || b < 0 || a >= side || b >= side) continue;
          sum += elevation[a * side + b];
          count++;
        }
      }
      levels.push(sum / count);
    }
  }
  const plot = (i, j) => [i * step, j * step, levels[j * (side + 1) + i]];

  // Fixed framing keeps annual height changes comparable across pathways.
  let tallest = 0;
  for (const key of ['frames', ...Object.keys(stand).filter(k => k.startsWith('ssp'))]) {
    for (const { trees } of stand[key]) {
      for (const item of trees) tallest = Math.max(tallest, item[2]);
    }
  }

  let painted = [];

  function pick(x, y) {
    let best = 13;
    let nearest = null;
    for (const {
      point: [px, py],
      top,
      index
    } of painted) {
      const distance = Math.hypot(px - x, Math.max(top - y, y - py, 0));
      if (distance <= best) {
        best = distance;
        nearest = index;
      }
    }
    return nearest;
  }

  function draw(width, height, angle, zoom, frame, selected, night, grid) {
    const ratio = Math.min(3, Math.max(2, devicePixelRatio), 2680 / width, 2240 / height);
    const w = Math.round(width * ratio);
    const h = Math.round(height * ratio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const a = (Math.PI * angle) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const scale = Math.min(width / 149, (height - 18) / Math.max(92, 74 + 1.55 * tallest));
    const tree = frame.trees[selected];
    const centre = tree || [half, half];
    const depth = (x, y) => (x - half) * s + (y - half) * c;
    const vertical = 1.55 * run;
    const project = (x, y, z) => [
      width / 2 + scale * ((x - half) * c - (y - half) * s),
      height * 0.5 + scale * (depth(x, y) * rise - (z - base - 3.2 - tallest * 0.48) * vertical)
    ];
    const [fx, fy] = project(centre[0], centre[1], ground(...centre) + (tree ? tree[2] / 2 : 0));
    const point = (x, y, z) => {
      const [u, v] = project(x, y, z);
      return [fx + (u - fx) * zoom, fy + (v - fy) * zoom];
    };

    const ink = night ? '#add2b8' : '#133e31';
    const bright = night ? '#b0d7b9' : '#87a998';
    const dark = night ? '#467661' : '#1c4c3d';

    function polygon(points, fill, border, weight = 0.6) {
      ctx.beginPath();
      for (const [x, y] of points) ctx.lineTo(x, y);
      if (fill) {
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (border) {
        ctx.strokeStyle = border;
        ctx.lineWidth = weight;
        ctx.stroke();
      }
    }

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const corners = [
      [0, 0],
      [side, 0],
      [side, side],
      [0, side]
    ];
    for (let i = 0; i < corners.length; i++) {
      const [x, y] = corners[i];
      const [tx, ty] = corners[(i + 1) % 4];
      const top = Array.from({ length: side + 1 }, (_, k) =>
        point(...plot(x + ((tx - x) * k) / side, y + ((ty - y) * k) / side))
      );
      polygon(
        [...top, point(tx * step, ty * step, base), point(x * step, y * step, base)],
        night ? '#294638' : '#ccdbd0',
        ink + '70'
      );
    }

    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const nodes = [plot(x, y), plot(x + 1, y), plot(x + 1, y + 1), plot(x, y + 1)];
        const pts = nodes.map(p => point(...p));
        const light = (nodes[0][2] - base) / 5;
        const hue = night ? 15 + light * 8 : 82 + light * 11;
        const fill = 'hsl(136 15% ' + hue + '%)';
        polygon(pts, fill, fill, 1.1);
      }
    }

    for (let j = 0; j <= side; j++) {
      const line = j === 0 || j === side ? ink + '9e' : grid ? ink + '4f' : null;
      if (!line) continue;
      for (const flip of [true, false]) {
        polygon(
          Array.from({ length: side + 1 }, (_, i) => point(...(flip ? plot(i, j) : plot(j, i)))),
          null,
          line,
          0.72
        );
      }
    }

    const unit = scale * zoom;
    painted = frame.trees
      .map(([x, y, h, d, kind], index) => {
        const p = point(x, y, ground(x, y));
        const length = h * unit * vertical;
        return { point: p, index, length, top: p[1] - length, d, kind, depth: depth(x, y) };
      })
      .sort((a, b) => a.depth - b.depth);

    // Low-contrast cast shadows keep even the smallest saplings grounded.
    for (const item of painted) {
      const {
        point: [x, y],
        length: l
      } = item;
      polygon(
        [
          [x, y],
          [x + l * 0.34, y + l * 0.026],
          [x + l * 0.61, y + l * 0.12],
          [x + l * 0.29, y + l * 0.11]
        ],
        night ? '#00171069' : '#36574530'
      );
    }

    for (const item of painted) {
      const {
        point: [x, y],
        top,
        length: l,
        kind,
        d,
        index
      } = item;
      const width = Math.max(1.4, Math.min(l * 0.2, (0.56 + d * 0.076) * unit));
      const conifer = kind >= 2 && kind <= 4;
      const trunk = Math.max(0.6, (d / 100) * unit);
      const accent = index === selected ? (night ? '#ffaf76' : '#cf461b') : null;
      polygon(
        [
          [x, y],
          [x, top + l * 0.16]
        ],
        null,
        ink,
        trunk
      );

      if (conifer) {
        const fill = kind === 4 ? dark : night ? '#8f9c58' : '#567047';
        const shade = kind === 4 ? bright : night ? '#e1d27a' : '#b6b963';
        const edge = sign => {
          const boughs = [[x, top]];
          const tiers = Math.min(10, Math.max(4, Math.round(l / 5)));
          for (let i = 1; i <= tiers; i++) {
            const t = i / tiers;
            const radius = sign * width * (0.2 + 0.8 * t) * (0.92 + 0.08 * Math.sin(i * 8 + index));
            boughs.push([x + radius, top + l * t * 0.87], [x + radius * 0.42, top + l * (t * 0.87 - 0.029)]);
          }
          boughs.push([x, top + l * 0.89]);
          return boughs;
        };
        const left = edge(-1);
        const right = edge(1);
        polygon([...left, ...right.slice().reverse()], accent || fill, ink, 0.54);
        polygon(left, accent || shade, null);
        if (l > 17) {
          for (let i = 1; i < left.length - 1; i += 2) {
            polygon([left[i], [x, left[i][1] - l * 0.085], right[i]], null, ink + '78', 0.48);
          }
        }
      } else {
        // Rounded deciduous crowns, engraved with a central stem and veins.
        const radius = width * (kind === 5 ? 1.8 : 1.52);
        const outline = [];
        for (let k = 0; k < 32; k++) {
          const phase = (k * Math.PI) / 16;
          const r = 1 + 0.057 * Math.sin(phase * 9 + index);
          outline.push([x + radius * r * Math.sin(phase), top + l * 0.33 * (1 - r * Math.cos(phase))]);
        }
        const fill = kind === 1 ? (night ? '#ac965e' : '#c8ae65') : night ? '#879957' : '#96ac76';
        const light = kind === 1 ? '#ecda91' : '#c9dba7';
        polygon(outline, accent || fill, ink, 0.62);
        polygon(outline.slice(16).concat([outline[0]]), accent || light, null);
        polygon(
          [
            [x, top + l * 0.7],
            [x, top + l * 0.12]
          ],
          null,
          ink + 'aa',
          0.62
        );
        for (let j = 0; j < 3; j++) {
          const mid = top + l * (0.32 + j * 0.14);
          polygon(
            [
              [x - radius * 0.7, mid - l * 0.12],
              [x, mid],
              [x + radius * 0.71, mid - l * 0.14]
            ],
            null,
            ink + '88',
            0.54
          );
        }
      }
    }

    const marker = painted.find(item => item.index === selected);
    return {
      bearing: Math.atan2(s, c * rise),
      pin: marker ? [marker.point[0], marker.top] : point(8, 8, ground(8, 8))
    };
  }

  return { draw, pick, name };
}
