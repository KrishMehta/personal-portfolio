import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function load(file, name) {
  const path = new URL('../' + file, import.meta.url);
  return runInNewContext(readFileSync(path, 'utf8') + '\n' + name, {}, { filename: file });
}

const grid = load('assets/healy.js', 'healy');
const createRelief = load('relief.js', 'createRelief');
const { size, climate } = grid;
const elevation = Buffer.from(grid.height, 'base64');
const clay = Buffer.from(grid.clay, 'base64');
const trees = Buffer.from(grid.trees, 'base64');
const heights = Uint16Array.from({ length: size*size }, (_, i) => elevation.readUInt16LE(2*i));

test('the 8 km terrain and both environmental grids stay aligned', () => {
  assert.equal((size - 1) * grid.spacing, 8000);
  assert.equal(elevation.length, size*size*2);
  assert.equal(clay.length, size*size);
  assert.equal(trees.length, size*size);
  assert.equal(clay.filter(v => v === 255).length, 84);
  assert.ok(trees.every(v => v <= 100));
  const sample = (row, col) => {
    const i = row * size + col;
    return [heights[i], clay[i], trees[i]];
  };
  assert.deepEqual(sample(100, 100), [989, 90, 29]);
  assert.deepEqual(sample(29, 25), [1701, 124, 0]);
  assert.deepEqual(sample(154, 178), [478, 116, 100]);
});

test('both climate scenarios cover every period at the nine sample locations', () => {
  assert.equal(climate.periods.length, 5);
  assert.equal(climate.periods[0][0], 1995);
  assert.equal(climate.periods.at(-1)[1], 2100);
  assert.equal(climate.historical[4], -4.2745);
  for (const series of [climate.ssp245, climate.ssp585]) {
    assert.equal(series.length, 4);
    for (const field of [climate.historical, ...series]) {
      assert.equal(field.length, 9);
      assert.ok(field.every(t => Number.isFinite(t) && t >= -5 && t <= 4));
    }
  }
});

test('taps select the nearest terrain sample on both halves of a grid square', () => {
  // A flat surface has an unambiguous inverse projection at every angle.
  const z = 680;
  const surface = createRelief({ getContext: () => null }, grid, new Uint16Array(size*size).fill(z));
  for (const angle of [36, 107, 218, 315]) {
    for (const zoom of [1, 1.62]) {
      const view = surface.camera(820, 610, angle, zoom, 20200);
      for (const [x,y] of [[.49,.46],[.51,.51],[.37,.79],[.9,.07],[.28,.22],[.85,.87]]) {
        const hit = view.project(x*grid.spacing, y*grid.spacing, z);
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
  for (const i of [29*size + 25, 154*size + 178, 20200]) {
    assert.equal(model.pick(view, ...view.point(i)), i);
  }
  const hidden = 36 * size + 56;
  const tapped = view.point(hidden);
  const visible = model.pick(view, ...tapped);
  assert.ok(heights[visible] > heights[hidden]);
});
