/* Environment sampling for the Mount Healy explorer. All spatial assignments
   are precomputed on the sphere. The DEM itself never changes between modes. */
'use strict';

function healyInputs(map, soil, climate) {
  const bytes = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));
  const { size: n, historical, future } = map;
  const centre = (n * n - 1) / 2;
  const dem = new DataView(bytes(map.height).buffer);
  const heights = Uint16Array.from({ length: n * n }, (_, i) => dem.getUint16(i * 2, true));
  const mean = heights.reduce((a, b) => a + b, 0) / heights.filter(h => h !== 0).length;
  const lapse = Float64Array.from(heights, h => ((h - mean) * -9.8) / 1000);
  const past = bytes(historical.ids);
  const projected = bytes(future.ids);

  function sample({ layer, variable, year, month, scenario, adjusted, mode }) {
    if (layer === 'elevation') {
      return {
        values: heights,
        site: heights[centre],
        bounds: [Math.min(...heights), Math.max(...heights)]
      };
    }

    let ids, cells, source, site, offset, spread;
    if (layer === 'soil') {
      ids = soil.ids;
      cells = soil.centres;
      source = soil[variable];
      site = soil.site[variable];
    } else {
      const futureYear = year > 2020;
      ids = futureYear ? projected : past;
      cells = futureYear ? future.cells : historical.cells;
      const series = futureYear ? climate[scenario] : historical.series;
      const index = 12 * (year - (futureYear ? 2021 : 1981)) + month - 1;
      const column = variable === 'tas' ? 0 : 2;
      source = series.map(series => series[index][column]);
      spread = series.map(series => series[index][column + 1]);
      site = source[ids[centre]];
      if (column === 0 && adjusted) offset = lapse;
    }

    // Both modes use the same target plot height. Switching the source
    // changes only the forcing, never the elevation correction.
    const at = (i, uniform) => {
      const v = uniform ? site : source[ids[i]];
      return v == null ? NaN : v + (offset ? offset[i] : 0);
    };
    const values = new Float64Array(ids.length);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < ids.length; i++) {
      const local = at(i, false);
      const single = at(i, true);
      values[i] = mode === 'site' ? single : local;
      // Keep the legend fixed across the two modes, even on missing tiles.
      if (Number.isFinite(local)) {
        lo = Math.min(lo, local);
        hi = Math.max(hi, local);
      }
      lo = Math.min(lo, single);
      hi = Math.max(hi, single);
    }
    const scale = variable === 'bedrock' || hi - lo < 1 ? 100 : 10;
    const bounds = [Math.floor(lo * scale) / scale, Math.ceil(hi * scale) / scale];
    if (bounds[0] === bounds[1]) bounds[1] += 1 / scale;
    return {
      values,
      bounds,
      ids,
      cells,
      at,
      source,
      spread,
      cell: i => (layer === 'soil' && mode === 'site' ? [63.755, -148.952] : cells[ids[mode === 'site' ? centre : i]])
    };
  }

  // This is a display-only buffer. Adjacent grid IDs occupy a second channel
  // for drawing a thin line on the true boundary, including equal-value cells.
  function texture(data, boundaries) {
    const {
      values,
      ids,
      bounds: [lo, hi]
    } = data;
    const pixels = new Float32Array(2 * values.length);
    for (let i = 0; i < values.length; i++) {
      const val = values[i];
      pixels[2 * i] = Number.isFinite(val) ? Math.max(0, Math.min(1, (val - lo) / (hi - lo))) : -1;
      if (boundaries) {
        const east = i % n < n - 1 && ids[i + 1] !== ids[i];
        const south = i < n * (n - 1) && ids[i + n] !== ids[i];
        pixels[2 * i + 1] = Number(east) + 2 * Number(south);
      }
    }
    return pixels;
  }

  return { heights, mean, centre, lapse, sample, texture };
}
