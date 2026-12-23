(() => {
  'use strict';

  if (
    typeof healy === 'undefined' ||
    typeof healySoil === 'undefined' ||
    typeof healyClimate === 'undefined' ||
    typeof healyInputs !== 'function' ||
    typeof createRelief !== 'function'
  ) {
    return;
  }

  const $ = selector => document.querySelector(selector);
  const all = selector => Array.from(document.querySelectorAll(selector));
  const root = document.documentElement;
  const canvas = $('.mountain');
  const { size: n, spacing } = healy;
  const inputs = healyInputs(healy, healySoil, healyClimate);
  const { heights, centre, lapse } = inputs;
  const relief = createRelief(canvas, healy, heights);
  const mid = (n - 1) / 2;
  const initialAngle = 36;
  const locations = { ridge: 29 * n + 25, valley: 154 * n + 178 };

  const measures = {
    elevation: ['Elevation', ' m', 0],
    tas: ['Temperature', ' °C', 2],
    pr: ['Precipitation', ' cm', 2],
    clay: ['Topsoil clay', '%', 1, 'Clay makes up this share of the soil by mass in the top 5 cm.'],
    sand: ['Topsoil sand', '%', 1, 'Sand makes up this share of the soil by mass in the top 5 cm.'],
    fc: [
      'Field capacity',
      '%',
      2,
      'SIBBORK uses clay and sand content to estimate how much water the organic layer holds after drainage.'
    ],
    wp: [
      'Wilting point',
      '%',
      2,
      'The model estimates the water content at which roots can no longer draw enough moisture from the organic layer.'
    ],
    bedrock: [
      'Bedrock depth',
      ' m',
      2,
      'SIBBORK uses the estimated depth to bedrock for the mineral layer, capped at 2 m.'
    ]
  };

  const palettes = {
    elevation: [
      ['#93b1a4', '#d1dfd3', '#fdfcf2'],
      ['#102620', '#214437', '#426957']
    ],
    tas: [
      ['#6798ad', '#f1ebcb', '#de7c50'],
      ['#226389', '#897d57', '#bd542d']
    ],
    pr: [
      ['#edefdb', '#86b8bc', '#356a97'],
      ['#182d2c', '#3d786e', '#769ebf']
    ],
    soil: [
      ['#f4efdc', '#d7b779', '#ae6848'],
      ['#292c26', '#76502f', '#ba8252']
    ]
  };

  const params = new URLSearchParams(location.search);
  const options = (selector, value, fallback) =>
    all(selector + ' option').some(o => o.value === value) ? value : fallback;
  const integer = (v, lo, hi, fallback) => (/^\d+$/.test(v) && +v >= lo && +v <= hi ? +v : fallback);
  const alias = { temperature: 'climate', vegetation: 'forest' };
  const requested = params.get('layer');
  let layer =
    all('[data-layer]').find(b => b.dataset.layer === requested)?.dataset.layer ||
    (Object.hasOwn(alias, requested) ? alias[requested] : 'elevation');
  let mode = params.get('mode') === 'site' ? 'site' : 'pixel';
  let selected =
    params.get('point') === 'valley' ? locations.valley : integer(params.get('point'), 0, n * n - 1, locations.ridge);

  // Preserve older Temperature links. New visits use the reference driver's SSP5-8.5.
  const defaultPathway = requested === 'temperature' ? 'ssp245' : 'ssp585';
  let scenario = Object.hasOwn(healyClimate, params.get('scenario')) ? params.get('scenario') : defaultPathway;
  let year = integer(params.get('year') || params.get('end'), 1981, 2100, 2050);
  let month = integer(params.get('month'), 1, 12, 7);
  let adjusted = params.get('adjust') === '1';
  $('#soil-field').value = options('#soil-field', params.get('field'), 'clay');
  $('#climate-field').value = options('#climate-field', params.get('field'), 'tas');

  let variable, data, field, view, style;
  let angle = initialAngle;
  let zoom = 1;
  let spinning = false;
  let lines = true;
  let drag = null;
  let frame = 0;
  let last = 0;
  let timer = 0;

  let forest;
  let stand;
  let loading = false;
  let failed = false;
  let tree = layer === 'forest' ? integer(params.get('tree'), 0, 399, -1) : -1;

  const timed = () => layer === 'climate' || layer === 'forest';
  const sampled = () => layer === 'climate' || layer === 'soil';
  const night = () => root.dataset.theme === 'dark';
  const preset = () => Object.keys(locations).find(key => locations[key] === selected);

  function saveSelection() {
    const next = new URL(location.href);
    for (const [key, val] of Object.entries({
      layer: layer !== 'elevation' && layer,
      mode: sampled() && mode === 'site' && mode,
      point:
        layer !== 'forest' &&
        (selected === locations.valley ? 'valley' : selected !== locations.ridge && String(selected)),
      tree: layer === 'forest' && tree >= 0 && String(tree),
      field: sampled() && !['tas', 'clay'].includes(variable) && variable,
      year: timed() && year,
      end: false,
      month: layer === 'climate' && month,
      scenario: timed() && scenario,
      adjust: variable === 'tas' && adjusted && 1
    })) {
      if (val) {
        next.searchParams.set(key, val);
      } else {
        next.searchParams.delete(key);
      }
    }
    if (location.href !== next.href) {
      try {
        history.replaceState(history.state, '', next);
      } catch {}
    }
  }

  function number(v, decimals = 0) {
    return v
      .toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
      .replace(/^-0(\.0+)?$/, match => match.slice(1))
      .replace('-', '−');
  }

  function format(value) {
    if (!Number.isFinite(value)) return 'No data';
    const [, unit, decimals] = measures[variable];
    return number(value, decimals) + unit;
  }

  function coordinates([lat, lon], places) {
    return number(lat, places) + '°N · ' + number(-lon, places) + '°W';
  }

  function pressed(attribute, active) {
    for (const element of all('button[data-' + attribute + ']')) {
      element.setAttribute('aria-pressed', String(element.dataset[attribute] === active));
    }
  }

  function labelIcon(control, label, icon) {
    control.setAttribute('aria-label', label);
    control.title = label;
    control.querySelector('use').setAttribute('href', '#i-' + icon);
  }

  function colour(hex) {
    return hex
      .slice(1)
      .match(/../g)
      .map(pair => parseInt(pair, 16) / 255);
  }

  function paint() {
    const paper = night() ? '#101c19' : '#fafbf8';
    if (layer !== 'forest') {
      const colours = (palettes[variable] || palettes.soil)[Number(night())];
      style = {
        bounds: data.bounds,
        field,
        lines,
        elevation: layer === 'elevation',
        palette: colours.map(colour),
        paper: colour(paper),
        ink: colour(night() ? '#cbebd5' : '#072e24')
      };
      $('.scale').style.background = 'linear-gradient(to right, ' + colours.join(',') + ')';
    }
    labelIcon($('.theme'), 'Switch to ' + (night() ? 'light' : 'dark') + ' theme', night() ? 'sun' : 'moon');
    $('meta[name="theme-color"]').content = paper;
    requestDraw();
  }

  function facts(first, value, second, other) {
    $('.facts div:first-child span').textContent = first;
    $('.facts div:first-child strong').textContent = value;
    $('.facts div:last-child span').textContent = second;
    $('.facts div:last-child strong').textContent = other;
  }

  function callout(title, value) {
    $('.sample b').textContent = title;
    $('.sample div span').textContent = value;
  }

  function readings() {
    const key = preset();
    const name =
      key === 'ridge'
        ? 'Ridge'
        : key === 'valley'
          ? 'Valley'
          : selected === centre
            ? 'Site centre'
            : 'Plot ' + ((selected % n) + 1) + ', ' + (Math.floor(selected / n) + 1);
    const title = measures[variable][0];
    const value = format(data.values[selected]);

    $('#measure').textContent = title;
    pressed('point', key);
    pressed('mode', mode);
    callout(name, value);

    if (layer === 'elevation') {
      const diff = heights[selected] - heights[centre];
      const subject = key ? 'The ' + key : 'This point';
      $('.explanation').textContent =
        (diff
          ? subject + ' sits ' + number(Math.abs(diff)) + ' m ' + (diff > 0 ? 'above' : 'below') + ' the site centre.'
          : 'This point is level with the site centre.') +
        ' SIBBORK uses each plot’s height to adjust the air temperature.';
      facts('Site centre', format(heights[centre]), key ? name : 'Selected plot', value);
    } else {
      const site = format(data.at(selected, true));
      const pixel = format(data.at(selected, false));
      $('[data-mode="site"] strong').textContent = site;
      $('[data-mode="pixel"] strong').textContent = pixel;
      const location = coordinates(data.cell(selected), layer === 'soil' ? 5 : 3);
      $('#selection').textContent =
        title +
        '. ' +
        name +
        '. Site centre input ' +
        site +
        '. Per pixel ' +
        pixel +
        '. ' +
        (timed()
          ? $('#month').selectedOptions[0].text + ' ' + year + '. ' + $('#scenario').selectedOptions[0].text
          : '');
      if (layer === 'soil') {
        $('.cell-info').textContent = location;
        $('.explanation').textContent =
          measures[variable][3] +
          (mode === 'site'
            ? ' One sample supplies the whole map.'
            : variable === 'bedrock'
              ? ' Each plot uses its closest grid cell.'
              : ' Stripes mark gaps in SoilGrids.');
      } else {
        const projected = year > 2020;
        const stat = variable === 'tas' ? 'mean temperature' : 'total precipitation';
        const id = data.ids[mode === 'site' ? centre : selected];
        const spread = projected ? ' · σ ' + format(data.spread[id]) : '';
        $('.cell-info').textContent = location + spread;
        const summary = projected
          ? 'Median monthly ' + stat + ' from five models. σ is their standard deviation.'
          : 'Monthly ' + stat + ' from NASA’s MERRA-2 reanalysis.';
        $('.explanation').textContent =
          summary +
          (variable === 'tas' && adjusted
            ? ' Both readings use this plot’s height relative to the 8 km map mean.'
            : mode === 'site'
              ? ' One cell supplies the site.'
              : ' Each plot uses its nearest cell.');
        $('#lapse').checked = adjusted;
        $('.adjust span').textContent = (lapse[selected] > 0 ? '+' : '') + number(lapse[selected], 2) + ' °C';
      }
    }

    if (layer === 'elevation') $('#selection').textContent = title + '. ' + name + ' ' + value + '.';
    const marker = field[2 * selected];
    $('.scale span').hidden = marker < 0;
    $('.scale span').style.left = Math.max(0, marker) * 100 + '%';
    $('.range span:first-child').textContent = format(data.bounds[0]);
    $('.range span:last-child').textContent = format(data.bounds[1]);
  }

  // Keep all annual output off the initial page request. A single asset
  // contains the shared history and four independent continuations.
  function loadForest() {
    if (loading || forest) return;
    failed = false;
    loading = true;
    const script = document.createElement('script');
    script.src = $('.stand').dataset.records;
    script.onerror = () => {
      loading = false;
      failed = true;
      if (layer === 'forest') setLayer();
    };
    script.onload = () => {
      loading = false;
      if (typeof healyForest === 'undefined' || typeof createForest !== 'function') {
        script.onerror();
        return;
      }
      forest = createForest($('.stand'), healyForest);
      initialiseTrends();
      if (layer === 'forest') setLayer();
    };
    document.head.append(script);
  }

  // All trajectories share one vertical scale. The break at the end of
  // 2020 marks the move from daily reanalysis to generated weather.
  const trends = new Map();

  function initialiseTrends() {
    const runs = Object.keys(healyClimate).map(key => [key, healyForest.frames.concat(healyForest[key])]);
    const max = Math.max(...runs.flatMap(([, frames]) => frames.map(f => f.biomassKg)));
    for (const [key, frames] of runs) {
      const points = frames.map(f => [(340 * (f.year - 1981)) / 119, 52 - (f.biomassKg * 48) / max]);
      trends.set(key, { points, path: 'M' + points.map(p => p.map(v => v.toFixed(2)).join(',')).join('L') });
    }
  }

  function showTrend() {
    const { points, path } = trends.get(scenario);
    if ($('.growth').dataset.pathway !== scenario) {
      $('.growth').dataset.pathway = scenario;
      $('.growth .curve').setAttribute('d', path);
      $('.growth .area').setAttribute('d', path + 'V56H0Z');
    }
    const [x, y] = points[year - 1981];
    $('.growth .cursor').setAttribute('d', 'M' + x + ',' + y + 'V56');
    $('.growth circle').setAttribute('cx', x);
    $('.growth circle').setAttribute('cy', y);
  }

  function forestReadings() {
    $('#measure').textContent = 'Valley forest';
    $('.facts').hidden = $('.stand-details').hidden = $('.year-controls').hidden = !forest;
    if (!forest) {
      if (!failed) loadForest();
      $('.sample-hint').textContent = 'Valley plot';
      $('.explanation').textContent = failed
        ? 'The forest data couldn’t load. Select Forest to try again.'
        : 'Loading the annual tree records…';
      return;
    }

    stand = year <= 2020 ? healyForest.frames[year - 1981] : healyForest[scenario][year - 2021];
    showTrend();
    const { stems, trees, biomassKg, gdd } = stand;
    $('.sample-hint').textContent = stems ? 'Select a tree to inspect' : 'Bare ground';
    if (!stems || tree >= stems) tree = -1;
    const chosen = trees[tree];

    const counts = new Map();
    for (const stem of trees) counts.set(forest.name(stem), (counts.get(forest.name(stem)) || 0) + 1);
    const list = [...counts]
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => v + ' ' + k.toLowerCase())
      .join(' · ');

    const weight = biomassKg < 1000 ? number(biomassKg, 1) + ' kg' : number(biomassKg / 1000, 2) + ' t';
    facts('Live trees', number(stems), 'Biomass', weight);
    $('.explanation').textContent =
      'One hectare, simulated from bare ground in 1981. ' +
      (year > 2020
        ? 'After 2020, the pathway drives daily temperatures and monthly rainfall.'
        : 'All pathways share the same historical weather through 2020.');
    $('.composition').textContent = stems ? list : 'No live trees this year. The first seedlings establish in 1991.';
    $('.tree-info').textContent = chosen
      ? forest.name(chosen) +
        ' · ' +
        number(chosen[2], 2) +
        ' m tall · ' +
        number(chosen[3], 2) +
        ' cm trunk diameter at breast height'
      : number(stand.basalArea, 2) + ' m² basal area · ' + number(gdd) + ' growing degree days';
    callout(
      chosen ? forest.name(chosen) : 'Valley · ' + year,
      chosen ? number(chosen[2], 2) + ' m' : number(stems) + ' trees'
    );

    $('#selection').textContent =
      'Simulation ' +
      year +
      '. ' +
      (year > 2020 ? $('#scenario').selectedOptions[0].text + '. ' : '') +
      stems +
      ' trees. Biomass ' +
      weight +
      '. ' +
      $('.tree-info').textContent;
  }

  function setLayer() {
    const trees = layer === 'forest';
    variable = sampled() ? $('#' + layer + '-field').value : layer;
    $('.explorer').dataset.layer = layer;
    pressed('layer', layer);

    $('.metric').hidden = !sampled();
    $('#measure').classList.toggle('sr-only', sampled());
    $('#climate-field').hidden = layer !== 'climate';
    $('#soil-field').hidden = layer !== 'soil';
    $('.facts').hidden = sampled();
    $('.sampling').hidden = $('.cell-info').hidden = !sampled();
    $('.stand-details').hidden = $('.stand').hidden = $('.play-years').hidden = !trees;
    $('.grid').style.display = trees ? 'none' : '';
    $('.points').hidden = $('.key').hidden = trees;
    $('.sample').hidden = trees && !forest;

    $('.site-title p span').textContent = trees ? '1 ha' : '8 × 8 km';
    if (!trees) $('.sample-hint').textContent = 'Select a point to inspect';
    $('.land').setAttribute('aria-label', trees ? 'Simulated valley forest' : 'Mount Healy terrain');
    $('.notes p').textContent = trees ? 'SIBBORK output' : 'Forest model inputs';
    $('.lines span').textContent = trees ? 'Plots' : 'Contours';
    canvas.setAttribute('aria-label', trees ? 'Rotate valley forest' : 'Rotate Mount Healy');
    $('#guide').textContent =
      'Use the arrow keys to rotate, or hold Shift and use the arrows to ' +
      (trees ? 'inspect individual trees.' : 'move the sample one pixel.') +
      ' Plus and minus zoom. Home resets the view. Escape returns to the project.';

    $('.year-controls').hidden = !timed();
    $('.growth').hidden = !trees || !forest;
    $('.adjust').hidden = variable !== 'tas';
    if (timed()) {
      $('#month').hidden = trees;
      $('#month').value = month;
      $('#scenario').value = trees || year > 2020 ? scenario : 'historical';
      $('#scenario').disabled = !trees && year <= 2020;
      $('#scenario option[value="historical"]').hidden = trees || year > 2020;
      $('#years').value = year;
      $('.period label').textContent = trees ? 'Biomass' : year > 2020 ? 'Projection' : 'Historical';
      $('.period output').textContent = year;
      $('#years').setAttribute('aria-valuetext', String(year));
    }

    if (trees) {
      forestReadings();
    } else {
      data = inputs.sample({ layer, variable, year, month, scenario, adjusted, mode });
      field = inputs.texture(data, layer === 'climate' && mode === 'pixel');
      readings();
    }
    paint();
  }

  function lattice() {
    const path = (x, y, z) =>
      view
        .project(x, y, z)
        .map(a => a.toFixed(1))
        .join(',');
    const edge = mid * spacing;
    let base = '';
    let posts = '';
    for (let d = -edge; d <= edge; d += 500) {
      base += 'M' + path(-edge, d) + 'L' + path(edge, d) + 'M' + path(d, -edge) + 'L' + path(d, edge);
    }
    for (const i of [0, n - 1, n * n - 1, n * (n - 1)]) {
      const x = ((i % n) - mid) * spacing;
      const y = (Math.floor(i / n) - mid) * spacing;
      posts += 'M' + path(x, y) + 'L' + path(x, y, heights[i]);
    }
    $('.grid path:first-child').setAttribute('d', base);
    $('.grid path:last-child').setAttribute('d', posts);
  }

  function draw(now) {
    frame = 0;
    if (spinning) {
      angle += Math.min(75, now - last) * 0.012;
      last = now;
    }
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;

    let x, y;

    if (layer === 'forest') {
      if (!forest || !stand) return;
      view = forest.draw(width, height, angle, zoom, stand, tree, night(), lines);
      [x, y] = view.pin;
    } else {
      view = relief.camera(width, height, angle, zoom, selected);
      relief.draw(view, style, spinning || !!drag?.moved);
      lattice();
      [x, y] = view.point(selected);
    }
    const pin = $('.sample');
    pin.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    pin.classList.toggle('flip', x > width - Math.min(width / 2, 245));
    pin.classList.toggle('below', y < (width < 530 ? 52 : 65));
    $('.compass').style.transform = 'rotate(' + view.bearing + 'rad)';
    $('.bearing').style.transform =
      'translate(' + 33 * Math.sin(view.bearing) + 'px,' + -33 * Math.cos(view.bearing) + 'px)';
    const degrees = ((Math.round(angle - initialAngle) % 360) + 360) % 360;
    if (String(degrees) !== canvas.getAttribute('aria-valuenow')) {
      canvas.setAttribute('aria-valuenow', degrees);
      canvas.setAttribute('aria-valuetext', degrees + ' degrees');
    }
    if (spinning) requestDraw();
  }

  function requestDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function spin(on) {
    spinning = on;
    last = performance.now();
    $('.spin span').textContent = on ? 'Pause' : 'Auto-rotate';
    $('.spin use').setAttribute('href', on ? '#i-pause' : '#i-play');
    requestDraw();
  }

  function magnify(on) {
    zoom = on ? 1.62 : 1;
    labelIcon($('.zoom-atlas'), on ? 'Zoom out' : 'Zoom in', on ? 'zoom-out' : 'zoom-in');
    requestDraw();
  }

  function contours(on) {
    lines = on;
    $('.lines').setAttribute('aria-pressed', String(lines));
    paint();
  }

  const change = () => {
    setLayer();
    saveSelection();
  };

  function playback(on) {
    clearInterval(timer);
    timer = 0;
    const control = $('.play-years');
    labelIcon(control, on ? 'Pause simulation' : 'Play simulation', on ? 'pause' : 'play');
    control.querySelector('span').textContent = on ? 'Pause' : 'Play';
    if (!on) return;
    if (year === 2100) year = 1981;
    tree = -1;
    change();
    timer = setInterval(() => {
      year++;
      change();
      if (year === 2100) playback(false);
    }, 350);
  }

  function reset() {
    playback(false);
    spin(false);
    angle = initialAngle;
    selected = locations.ridge;
    tree = -1;
    mode = 'pixel';
    magnify(false);
    contours(true);
    change();
  }

  function sample(i) {
    selected = i;
    spin(false);
    readings();
    saveSelection();
    requestDraw();
  }

  function selectTree(i) {
    playback(false);
    spin(false);
    tree = i ?? -1;
    forestReadings();
    saveSelection();
    requestDraw();
  }

  for (const button of all('[data-layer]')) {
    button.addEventListener('click', () => {
      playback(false);
      const next = button.dataset.layer;
      if (next !== layer && [next, layer].includes('forest')) {
        magnify(false);
        tree = -1;
      }
      if (next === 'forest') failed = false;
      layer = next;
      change();
    });
  }

  for (const button of all('[data-mode]')) {
    button.addEventListener('click', () => {
      mode = button.dataset.mode;
      change();
    });
  }
  for (const button of all('[data-point]')) {
    button.addEventListener('click', () => sample(locations[button.dataset.point]));
  }

  for (const select of all('.metric select')) select.addEventListener('change', change);
  $('#scenario').addEventListener('change', event => {
    playback(false);
    scenario = event.target.value;
    tree = -1;
    change();
  });
  $('#month').addEventListener('change', event => {
    month = Number(event.target.value);
    change();
  });
  $('#lapse').addEventListener('change', event => {
    adjusted = event.target.checked;
    change();
  });
  $('#years').addEventListener('input', event => {
    playback(false);
    year = Number(event.target.value);
    tree = -1;
    change();
  });

  $('.locate').addEventListener('click', () => {
    selected = locations.valley;
    $('button[data-layer="elevation"]').click();
    canvas.focus();
    canvas.scrollIntoView({ block: 'center' });
  });

  $('.play-years').addEventListener('click', () => playback(!timer));
  $('.zoom-atlas').addEventListener('click', () => magnify(zoom === 1));
  $('.spin').addEventListener('click', () => spin(!spinning));
  $('.lines').addEventListener('click', () => contours(!lines));
  $('.home-view').addEventListener('click', reset);
  $('.theme').addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('km-theme', root.dataset.theme);
    } catch {}
    paint();
  });

  const exit = $('.exit-atlas');
  exit.addEventListener('click', event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (
      history.length > 1 &&
      document.referrer &&
      new URL(document.referrer).origin === location.origin &&
      /\/(index(\.html)?)?$/.test(new URL(document.referrer).pathname)
    ) {
      event.preventDefault();
      history.back();
    }
  });

  document.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Escape') exit.click();
    if (['+', '=', '-'].includes(event.key)) {
      event.preventDefault();
      magnify(event.key !== '-');
    }

    if (event.target !== canvas) return;
    const offsets = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: n, ArrowUp: -n };
    const rotations = { ArrowRight: 10, ArrowLeft: -10, ArrowDown: -10, ArrowUp: 10, PageUp: 45, PageDown: -45 };
    if (event.shiftKey && Object.hasOwn(offsets, event.key)) {
      event.preventDefault();

      if (layer === 'forest') {
        if (stand?.stems) {
          const advance = event.key === 'ArrowRight' || event.key === 'ArrowDown';
          selectTree(tree < 0 ? 0 : (tree + (advance ? 1 : -1) + stand.stems) % stand.stems);
        }
        return;
      }
      const next = selected + offsets[event.key];
      if (next >= 0 && next < n * n && Math.abs((next % n) - (selected % n)) <= 1) sample(next);
    } else if (Object.hasOwn(rotations, event.key) || event.key === 'End') {
      event.preventDefault();
      angle = event.key === 'End' ? initialAngle + 359 : angle + rotations[event.key];
      spin(false);
    } else if (event.key === 'Home') {
      event.preventDefault();
      reset();
    }
  });

  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    spin(false);
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, angle, moved: false };
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (Math.hypot(dx, event.clientY - drag.y) > 4) drag.moved = true;
    if (drag.moved) {
      angle = drag.angle + (dx * 240) / canvas.clientWidth;
      requestDraw();
    }
  });
  canvas.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId || drag.moved || !view) return;
    const rect = canvas.getBoundingClientRect();

    if (layer === 'forest') {
      if (forest && stand) selectTree(forest.pick(event.clientX - rect.left, event.clientY - rect.top));
      return;
    }
    const i = relief.pick(view, event.clientX - rect.left, event.clientY - rect.top);
    if (i !== null) sample(i);
  });

  function release() {
    drag = null;
    canvas.classList.remove('dragging');
    requestDraw();
  }

  canvas.addEventListener('lostpointercapture', release);
  canvas.addEventListener('pointercancel', release);

  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    spin(false);
    release();
    relief.initialise();
  });
  canvas.addEventListener('webglcontextrestored', () => {
    relief.initialise();
    requestDraw();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      spin(false);
      playback(false);
    }
  });

  new ResizeObserver(requestDraw).observe($('.map'));
  setLayer();
  $('.alternative').hidden = true;
  for (const node of all('.theme, .zoom-atlas, .layers, .land, .readings, .map-controls')) node.hidden = false;
})();
