(() => {
  "use strict";
  // Keep the project and its explanation accessible if a data file fails.
  if (typeof healy === "undefined" || typeof createRelief !== "function") return;
  const $ = selector => document.querySelector(selector);
  const all = selector => Array.from(document.querySelectorAll(selector));
  const canvas = $(".map canvas");
  const root = document.documentElement;
  const { size: n, spacing, climate } = healy;
  const mid = (n - 1) / 2, centre = mid*n + mid;
  const bytes = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));
  const elevation = new DataView(bytes(healy.height).buffer);
  const heights = Uint16Array.from({length: n*n}, (_, i) => elevation.getUint16(i*2, true));
  const clay = Float32Array.from(bytes(healy.clay), v => v === 255 ? NaN : v/10);
  const trees = bytes(healy.trees);
  const relief = createRelief(canvas, healy, heights);
  const locations = { ridge: 29*n + 25, valley: 154*n + 178 };
  const initialAngle = 36;
  const modes = {
    elevation: {
      name: "Elevation", bounds: [424, 1753], unit: " m", decimals: 0, values: heights,
      light: ["#93b1a4", "#d1dfd3", "#fdfcf2"], dark: ["#102620", "#214437", "#426957"],
      site: "The entire map takes its colour from the site centre. Contours still follow the terrain."
    },
    temperature: {
      name: "Air temperature", bounds: [-5, 4], unit: " °C", decimals: 1,
      light: ["#659db3", "#f1ebcb", "#da713d"], dark: ["#226389", "#897d57", "#bd542d"],
      pixel: "A 20-year average of daily highs and lows, interpolated from a 4 km climate grid.",
      site: "The site’s 20-year average comes from a single 4 km climate cell at the centre."
    },
    soil: {
      name: "Topsoil clay", bounds: [7.9, 13.3], unit: "%", decimals: 1, values: clay,
      light: ["#f4efdc", "#d7b779", "#ab613c"], dark: ["#292c26", "#76502f", "#ba8252"],
      pixel: "Clay in the top 5 cm of soil, sampled from a 250 m grid. Stripes mark missing estimates.",
      site: "One clay estimate from the top 5 cm of soil at the centre stands in for the whole site."
    },
    vegetation: {
      name: "Tree cover", bounds: [0, 100], unit: "%", decimals: 0, values: trees,
      light: ["#ebebd9", "#9aba78", "#267254"], dark: ["#2b3229", "#3e6c48", "#7eb174"],
      pixel: "The share of each 40 m square mapped as trees in 2021. Compare the ridge with the valley.",
      site: "Trees cover 29% of the central square on the 2021 map. Here, that value applies everywhere."
    }
  };
  const params = new URLSearchParams(location.search);
  let layer = Object.hasOwn(modes, params.get("layer")) ? params.get("layer") : "elevation";
  let mode = params.get("mode") === "site" ? "site" : "pixel";
  let selected = locations.ridge;
  const point = params.get("point");
  if (point === "valley") selected = locations.valley;
  else if (point && /^\d+$/.test(point) && +point < n*n) selected = +point;
  let scenario = params.get("scenario") === "ssp585" ? "ssp585" : "ssp245";
  const period = climate.periods.findIndex(([, end]) => end === Number(params.get("end")));
  let years = period < 0 ? 1 : period;
  let angle = initialAngle, focus = selected, zoom = 1;
  let spinning = false, lines = true, drag = null;
  let view, style, frame = 0, last = 0;
  let values, field;

  function saveSelection() {
    const next = new URL(location.href);
    for (const [key, val] of Object.entries({
      layer: layer !== "elevation" && layer,
      mode: mode === "site" && mode,
      point: selected === locations.valley ? "valley" : selected !== locations.ridge && String(selected),
      end: layer === "temperature" && years !== 1 && climate.periods[years][1],
      scenario: layer === "temperature" && years && scenario === "ssp585" && scenario
    })) {
      if (val) next.searchParams.set(key, val);
      else next.searchParams.delete(key);
    }
    if (location.href !== next.href) {
      try { history.replaceState(history.state, "", next); } catch {}
    }
  }

  // The nine samples span the original 8 km square. Interpolate only the
  // display, never imply that the source resolves individual 40 m patches.
  function temperatures(grid) {
    const mix = (a, b, f) => a + (b-a)*f;
    return Float32Array.from({length: n*n}, (_, i) => {
      const x = (i % n) / mid, y = Math.floor(i/n) / mid;
      const col = Math.min(1, Math.floor(x)), row = Math.min(1, Math.floor(y));
      const p = row*3 + col;
      return mix(mix(grid[p], grid[p+1], x-col), mix(grid[p+3], grid[p+4], x-col), y-row);
    });
  }
  const baseline = temperatures(climate.historical);

  function format(value) {
    if (!Number.isFinite(value)) return "No data";
    const { unit, decimals } = modes[layer];
    const number = value.toLocaleString("en-GB", {
      minimumFractionDigits: decimals, maximumFractionDigits: decimals
    }).replace(/^-0\.0$/, "0.0").replace("-", "−");
    return number + unit;
  }
  function pressed(attribute, active) {
    for (const element of all("[data-" + attribute + "]")) {
      element.setAttribute("aria-pressed", String(element.dataset[attribute] === active));
    }
  }
  function labelIcon(control, label, icon) {
    control.setAttribute("aria-label", label);
    control.title = label;
    control.querySelector("use").setAttribute("href", "#i-" + icon);
  }
  function colour(hex) {
    return hex.slice(1).match(/../g).map(pair => parseInt(pair, 16)/255);
  }
  function paint() {
    const { bounds, light, dark } = modes[layer];
    const night = root.dataset.theme === "dark";
    const colours = night ? dark : light;
    const paper = night ? "#101c19" : "#fafbf8";
    style = {
      bounds, field, lines, elevation: layer === "elevation",
      value: mode === "site" ? field[centre] : -1,
      palette: colours.map(colour), paper: colour(paper), ink: colour(night ? "#cbebd5" : "#072e24")
    };
    $(".scale").style.background = "linear-gradient(to right, " + colours.join(",") + ")";
    labelIcon($(".theme"), "Switch to " + (night ? "light" : "dark") + " theme", night ? "sun" : "moon");
    $('meta[name="theme-color"]').content = paper;
    requestDraw();
  }
  function readings() {
    const data = modes[layer];
    const site = format(values[centre]), pixel = format(values[selected]);
    const value = mode === "site" ? site : pixel;
    const preset = Object.keys(locations).find(key => locations[key] === selected);
    const name = preset === "ridge" ? "Ridge" : preset === "valley" ? "Valley" :
      selected === centre ? "Site centre" : "Pixel " + (selected % n + 1) + ", " + (Math.floor(selected/n) + 1);
    const marker = mode === "site" ? field[centre] : field[selected];
    const time = climate.periods[years].join("–");
    pressed("layer", layer);
    pressed("mode", mode);
    pressed("point", preset);
    pressed("scenario", scenario);
    $("#measure").textContent = data.name;
    let explanation = data[mode];
    if (layer === "elevation" && mode === "pixel") {
      const difference = heights[selected] - heights[centre];
      const place = preset ? "The " + preset : "This point";
      const comparison = difference === 0 ? "is level with" :
        "sits " + Math.abs(difference).toLocaleString("en-GB") + " m " + (difference > 0 ? "above" : "below");
      explanation = place + " " + comparison + " the site centre. Select either reading to colour the map.";
    }
    if (layer === "temperature" && years) {
      const i = mode === "site" ? centre : selected;
      const change = (values[i] - baseline[i]).toFixed(1);
      const emissions = scenario === "ssp245" ? "intermediate" : "very high";
      explanation = "With " + emissions + " emissions, the projected average is " + change +
        " °C warmer than in 1995–2014. " + (mode === "site" ? "One 4 km cell supplies the site." : "Values are interpolated from a 4 km grid.");
    }
    $(".explanation").textContent = explanation;
    $(".sample b").textContent = mode === "site" ? "Site centre" : name;
    $(".sample div span").textContent = value;
    $('[data-mode="site"] strong').textContent = site;
    $('[data-mode="pixel"] strong').textContent = pixel;
    $(".scale span").hidden = marker < 0;
    $(".scale span").style.left = marker*100 + "%";
    $(".range span:first-child").textContent = format(data.bounds[0]);
    $(".range span:last-child").textContent = format(data.bounds[1]);
    $(".climate").hidden = layer !== "temperature";
    $("#years").value = years;
    $("#years").setAttribute("aria-valuetext", time);
    $(".period label").textContent = years ? "Projection" : "Historical baseline";
    $(".period output").textContent = time;
    for (const button of all("[data-scenario]")) button.disabled = !years;
    const detail = layer === "temperature" ? ", " + time + (years ? ", " + $('[aria-pressed=true][data-scenario]').textContent : "") : "";
    $("#selection").textContent = data.name + detail + ". Site centre " + site + ". " + name + " " + pixel +
      ". Displaying " + (mode === "site" ? "one value for the site." : "values per pixel.");
    paint();
  }
  function setLayer() {
    const data = modes[layer];
    values = layer === "temperature" ? years ? temperatures(climate[scenario][years - 1]) : baseline : data.values;
    const [lo, hi] = data.bounds;
    field = Float32Array.from(values, v => Number.isNaN(v) ? -1 : Math.max(0,Math.min(1, (v-lo)/(hi-lo))));
    readings();
  }

  function lattice() {
    const path = (x, y, z) => view.project(x, y, z).map(a => a.toFixed(1)).join(",");
    const edge = mid * spacing;
    let base = "", posts = "";
    for (let d = -edge; d <= edge; d += 500) {
      base += "M" + path(-edge, d) + "L" + path(edge, d) + "M" + path(d, -edge) + "L" + path(d, edge);
    }
    for (const i of [0,n-1,n*n-1,n*(n-1)]) {
      const x = (i%n - mid)*spacing, y = (Math.floor(i/n) - mid)*spacing;
      posts += "M" + path(x,y) + "L" + path(x,y,heights[i]);
    }
    $(".grid path:first-child").setAttribute("d", base);
    $(".grid path:last-child").setAttribute("d", posts);
  }
  function draw(now) {
    frame = 0;
    if (spinning) {
      angle += Math.min(75, now - last) * .012;
      last = now;
    }
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    view = relief.camera(width, height, angle, zoom, focus);
    relief.draw(view, style, spinning || !!drag?.moved);
    lattice();
    const [x, y] = view.point(mode === "site" ? centre : selected);
    const pin = $(".sample");
    pin.style.transform = "translate(" + x + "px," + y + "px)";
    pin.classList.toggle("flip", x > width - Math.min(width/2, 235));
    pin.classList.toggle("below", y < (width < 530 ? 52 : 65));
    $(".compass").style.transform = "rotate(" + view.bearing + "rad)";
    $(".bearing").style.transform = "translate(" + (33*Math.sin(view.bearing)) + "px," + (-33*Math.cos(view.bearing)) + "px)";
    const degrees = (Math.round(angle - initialAngle) % 360 + 360) % 360;
    if (String(degrees) !== canvas.getAttribute("aria-valuenow")) {
      canvas.setAttribute("aria-valuenow", degrees);
      canvas.setAttribute("aria-valuetext", degrees + " degrees");
    }
    if (spinning) requestDraw();
  }
  function requestDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function spin(on) {
    spinning = on;
    last = performance.now();
    $(".spin span").textContent = on ? "Pause" : "Auto-rotate";
    $(".spin use").setAttribute("href", on ? "#i-pause" : "#i-play");
    requestDraw();
  }
  function magnify(on) {
    focus = mode === "site" ? centre : selected;
    zoom = on ? 1.62 : 1;
    labelIcon($(".zoom-atlas"), on ? "Zoom out" : "Zoom in", on ? "zoom-out" : "zoom-in");
    requestDraw();
  }
  function contours(on) {
    lines = on;
    $(".lines").setAttribute("aria-pressed", String(lines));
    paint();
  }
  function reset() {
    spin(false);
    angle = initialAngle;
    selected = locations.ridge;
    mode = "pixel";
    magnify(false);
    contours(true);
    readings();
    saveSelection();
  }
  function sample(i) {
    selected = i;
    mode = "pixel";
    focus = selected;
    spin(false);
    readings();
    saveSelection();
  }

  for (const button of all("[data-layer]")) button.addEventListener("click", () => {
    layer = button.dataset.layer;
    setLayer();
    saveSelection();
  });
  for (const button of all("[data-mode]")) button.addEventListener("click", () => {
    mode = button.dataset.mode;
    focus = mode === "site" ? centre : selected;
    readings();
    saveSelection();
  });
  for (const button of all("[data-point]")) button.addEventListener("click", () => sample(locations[button.dataset.point]));
  for (const button of all("[data-scenario]")) button.addEventListener("click", () => {
    scenario = button.dataset.scenario;
    setLayer();
    saveSelection();
  });
  $("#years").addEventListener("input", event => {
    years = Number(event.target.value);
    setLayer();
    saveSelection();
  });
  $(".zoom-atlas").addEventListener("click", () => magnify(zoom === 1));
  $(".spin").addEventListener("click", () => spin(!spinning));
  $(".lines").addEventListener("click", () => contours(!lines));
  $(".home-view").addEventListener("click", reset);
  $(".theme").addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("km-theme", root.dataset.theme); } catch {}
    paint();
  });
  const exit = $(".exit-atlas");
  exit.addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (history.length > 1 && document.referrer && new URL(document.referrer).origin === location.origin &&
        /\/(index(\.html)?)?$/.test(new URL(document.referrer).pathname)) {
      event.preventDefault();
      history.back();
    }
  });
  document.addEventListener("keydown", event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") exit.click();
    if (["+", "=", "-"].includes(event.key)) {
      event.preventDefault();
      magnify(event.key !== "-");
    }
    if (event.target !== canvas) return;
    const offsets = {ArrowRight: 1, ArrowLeft: -1, ArrowDown: n, ArrowUp: -n};
    const rotations = {ArrowRight: 10, ArrowLeft: -10, ArrowDown: -10, ArrowUp: 10, PageUp: 45, PageDown: -45};
    if (event.shiftKey && Object.hasOwn(offsets, event.key)) {
      event.preventDefault();
      const next = selected + offsets[event.key];
      if (next >= 0 && next < n*n && Math.abs(next%n - selected%n) <= 1) sample(next);
    } else if (Object.hasOwn(rotations, event.key) || event.key === "End") {
      event.preventDefault();
      angle = event.key === "End" ? initialAngle+359 : angle + rotations[event.key];
      spin(false);
    } else if (event.key === "Home") {
      event.preventDefault();
      reset();
    }
  });
  canvas.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return;
    spin(false);
    canvas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, angle, moved: false };
    canvas.classList.add("dragging");
  });
  canvas.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    if (Math.hypot(dx, event.clientY-drag.y) > 4) drag.moved = true;
    if (drag.moved) {
      angle = drag.angle + dx * 240 / canvas.clientWidth;
      requestDraw();
    }
  });
  canvas.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId || drag.moved || !view) return;
    const rect = canvas.getBoundingClientRect();
    const i = relief.pick(view, event.clientX - rect.left, event.clientY - rect.top);
    if (i !== null) sample(i);
  });
  function release() {
    drag = null;
    canvas.classList.remove("dragging");
    requestDraw();
  }
  canvas.addEventListener("lostpointercapture", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    spin(false);
    release();
    relief.initialise();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    relief.initialise();
    requestDraw();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) spin(false);
  });
  new ResizeObserver(requestDraw).observe($(".map"));
  setLayer();
  $(".alternative").hidden = true;
  for (const node of all(".theme, .zoom-atlas, .layers, .land, .readings, .map-controls")) node.hidden = false;
})();
