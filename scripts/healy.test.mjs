import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function load(file, name) {
  const path = new URL('../' + file, import.meta.url);
  return runInNewContext(readFileSync(path, 'utf8') + '\n' + name, { atob }, { filename: file });
}

const grid = load('assets/healy.js', 'healy');
const createRelief = load('relief.js', 'createRelief');

const climate = load('assets/healy-climate.js', 'healyClimate');
const stand = load('assets/healy-forest.js', 'healyForest');
const soil = load('assets/healy-soil.js', 'healySoil');
const inputs = load('healy-inputs.js', 'healyInputs')(grid, soil, climate);
const { heights, centre, lapse } = inputs;
const { size } = grid;
const ridge = 29 * size + 25;
const valley = 154 * size + 178;
const future = ['ssp126', 'ssp245', 'ssp370', 'ssp585'];
const params = { layer: 'climate', variable: 'tas', scenario: 'ssp245', mode: 'pixel', year: 2050, month: 7 };
const approx = (x, y, tol = 1e-8) => assert.ok(Math.abs(x - y) < tol, x + ' is not close to ' + y);

test('fixed Mount Healy elevations and lapse correction match the DEM', () => {
  assert.equal((size - 1) * grid.spacing, 8000);
  assert.equal(Buffer.from(grid.height, 'base64').length, size * size * 2);
  assert.deepEqual([heights[centre], heights[ridge], heights[valley]], [989, 1701, 478]);
  for (const mode of ['site', 'pixel']) {
    const dem = inputs.sample({ layer: 'elevation', mode });
    assert.equal(dem.values, heights);
    assert.deepEqual([...dem.bounds], [424, 1753]);
  }
  approx(inputs.mean, 886.297, 0.001);
  approx(lapse[ridge] - lapse[valley], (-9.8 * (1701 - 478)) / 1000);
  approx(
    lapse.reduce((a, b) => a + b, 0),
    0,
    1e-6
  );
});

test('nearest source cells agree with the reference spherical mapper', () => {
  for (const [gridPart, totals] of [
    [grid.historical, [23115, 17286]],
    [grid.future, [4697, 18292, 3544, 13868]]
  ]) {
    const ids = Buffer.from(gridPart.ids, 'base64');
    assert.equal(ids.length, 40401);
    assert.deepEqual(
      totals.map((_, i) => ids.filter(id => i === id).length),
      totals
    );
  }
  const map = inputs.sample(params);
  assert.deepEqual([...map.cell(centre)], [63.875, -148.875]);
  assert.deepEqual([...map.cell(ridge)], [63.875, -149.125]);
  assert.deepEqual([...map.cell(valley)], [63.625, -148.875]);
  const display = inputs.texture(map, true);
  assert.equal(new Set(map.values).size, new Set(map.source).size);
  let boundaries = 0;
  for (let i = 0; i < size * size; i++) {
    const east = i % size < size - 1 && map.ids[i] !== map.ids[i + 1];
    const south = i < size * (size - 1) && map.ids[i] !== map.ids[i + size];
    const mask = display[i * 2 + 1];
    assert.equal(mask, Number(east) + Number(south) * 2);
    if (mask) boundaries++;
  }
  assert.ok(boundaries > 395 && boundaries < 430);
});

test('applying the lapse rate changes both readings by exactly the same offset and never alters rain', () => {
  for (const mode of ['site', 'pixel']) {
    for (const year of [1981, 2020, 2021, 2100]) {
      const raw = inputs.sample({ ...params, year, mode });
      const adjusted = inputs.sample({ ...params, year, mode, adjusted: true });
      const rain = inputs.sample({ ...params, year, mode, adjusted: true, variable: 'pr' });
      assert.equal(new Set(rain.values).size, mode === 'site' ? 1 : new Set(rain.source).size);
      for (const i of [ridge, valley, centre]) {
        approx(adjusted.values[i] - raw.values[i], lapse[i]);
        for (const single of [false, true]) {
          approx(adjusted.at(i, single) - raw.at(i, single), lapse[i]);
          approx(rain.at(i, single), rain.source[raw.ids[single ? centre : i]]);
        }
      }
    }
  }
});

test('every monthly weather input is present, with no artificial spread in historical weather', () => {
  assert.deepEqual(Object.keys(climate).sort(), future);
  for (const id of ['historical', ...future]) {
    const past = id === 'historical';
    const series = past ? grid.historical.series : climate[id];
    assert.equal(series.length, past ? 2 : 4);
    for (const cell of series) {
      assert.equal(cell.length, past ? 480 : 960);
      for (const [t, sd, rain, rainSd] of cell) {
        assert.ok(Number.isFinite(t) && t > -80 && t < 60);
        assert.ok(Number.isFinite(rain) && rain >= 0 && rain < 150);
        for (const s of [sd, rainSd]) assert.ok(past ? s === null : Number.isFinite(s) && s >= 0);
      }
    }
    const dec = inputs.sample({ ...params, month: 12, year: past ? 2020 : 2100, scenario: id });
    assert.equal(dec.values[valley], series.at(-1).at(-1)[0]);
    assert.equal(dec.spread.at(-1), series.at(-1).at(-1)[1]);
  }
  assert.deepEqual([...grid.historical.series[1][0]], [-9.5974, null, 3.855, null]);
});

test('topsoil and derived hydrology use actual SoilGrids assignments, preserving gaps', () => {
  assert.equal(soil.centres.length, 2800);
  assert.equal(new Set(soil.ids).size, 2730);
  assert.equal(soil.ids.length, 40401);
  assert.equal(soil.clay.filter(x => x === null).length, 8);
  const values = {
    clay: [9, 10.8, 11.6],
    sand: [41.1, 43.1, 33.6],
    fc: [24.48498, 24.07294, 26.0532],
    wp: [9.10826, 9.50823, 9.80423],
    bedrock: [1.48, 0.94, 2]
  };
  for (const [variable, [site, peak, floor]] of Object.entries(values)) {
    const args = { layer: 'soil', variable, mode: 'pixel' };
    const perPlot = inputs.sample(args);
    assert.equal(perPlot.values[ridge], peak);
    assert.equal(perPlot.values[valley], floor);
    assert.equal(perPlot.at(valley, true), site);
    const uniform = inputs.sample({ ...args, mode: 'site' });
    assert.ok(uniform.values.every(v => v === site));
    assert.equal(inputs.texture(perPlot, false).filter(v => v < 0).length, variable === 'bedrock' ? 0 : 110);
  }
});

test('each forest series continues the shared one-hectare history with valid annual records', () => {
  assert.equal(stand.side * stand.step, 100);
  assert.equal(stand.elevation.length, 100);
  assert.equal(stand.frames.length, 40);
  assert.equal(stand.frames[0].stems, 0);
  assert.equal(stand.frames[10].stems, 400);
  assert.equal(stand.frames.at(-1).biomassKg, 523.26);
  const totals = new Set();
  for (const key of future) {
    assert.equal(stand[key].length, 80);
    const run = stand.frames.concat(stand[key]);
    let last = 0;
    for (const [i, f] of run.entries()) {
      assert.equal(f.year, 1981 + i);
      assert.equal(f.trees.length, f.stems);
      assert.equal(f.stems, last + f.recruits - f.deaths);
      assert.ok(f.stems <= 400 && f.recruits >= 0 && f.deaths >= 0);
      assert.ok(f.gdd >= 0 && f.biomassKg >= 0 && f.basalArea >= 0);
      const plots = new Array(100).fill(0);
      let area = 0;
      for (const [x, y, h, d, kind] of f.trees) {
        assert.ok(0 <= x && x < 100 && 0 <= y && y < 100 && h > 0 && d > 0);
        assert.ok(stand.species[kind]);
        area += Math.PI * (d / 200) ** 2;
        plots[Math.floor(y / 10) * 10 + Math.floor(x / 10)]++;
      }
      assert.ok(Math.max(...plots) <= 4);
      approx(area, f.basalArea, 0.001);
      last = f.stems;
    }
    totals.add(run.at(-1).biomassKg);
  }
  assert.equal(totals.size, 4);
  assert.deepEqual([...climate.ssp585[0][0]], [-14.8712, 4.65, 2.8216, 1.2101]);
  assert.deepEqual([...climate.ssp585[3].at(-1)], [-9.9037, 2.0972, 6.4411, 3.6838]);
  assert.equal(stand.ssp585.at(-1).biomassKg, 12069.84);
  assert.equal(stand.ssp126.at(-1).biomassKg, 10224.77);
  for (const key of ['ssp585', 'ssp126']) assert.equal(stand[key].at(-1).stems, 300);
});

test('taps select the nearest terrain sample on both halves of a grid square', () => {
  // A flat surface has an unambiguous inverse projection at every angle.
  const z = 680;
  const surface = createRelief({ getContext: () => null }, grid, new Uint16Array(size * size).fill(z));
  for (const angle of [36, 107, 218, 315]) {
    for (const zoom of [1, 1.62]) {
      const view = surface.camera(820, 610, angle, zoom, 20200);
      for (const [x, y] of [
        [0.49, 0.46],
        [0.51, 0.51],
        [0.37, 0.79],
        [0.9, 0.07],
        [0.28, 0.22],
        [0.85, 0.87]
      ]) {
        const hit = view.project(x * grid.spacing, y * grid.spacing, z);
        const expected = (100 + Math.round(y)) * size + 100 + Math.round(x);
        assert.equal(surface.pick(view, ...hit), expected);
      }
      assert.equal(surface.pick(view, ...view.project(-4400, 0, z)), null);
    }
  }
});

test('on a steep slope the front surface wins over a hidden pixel', () => {
  const model = createRelief({ getContext: () => null }, grid, heights);
  const view = model.camera(850, 630, 36, 1, 20200);
  for (const i of [29 * size + 25, 154 * size + 178, 20200]) {
    assert.equal(model.pick(view, ...view.point(i)), i);
  }
  const hidden = 36 * size + 56;
  const tapped = view.point(hidden);
  const visible = model.pick(view, ...tapped);
  assert.ok(heights[visible] > heights[hidden]);
});
