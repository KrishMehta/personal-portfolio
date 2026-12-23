# Personal Portfolio

This repository contains the [portfolio](https://krishvmehta.com/), public CV, credits and [Mount Healy demo](https://krishvmehta.com/sibbork). The site uses HTML, CSS and JavaScript with locally hosted fonts and terrain data. There are no third-party build dependencies.

## Preview

Open `index.html` directly, or run the portfolio build with Node.js and serve the result at [localhost:8000](http://localhost:8000/).

```sh
node scripts/build.mjs
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

## Editing

- `index.html` contains the page text, experience and project details. The first three project articles appear under Selected work.
- `style.css` defines the responsive layout and both colour themes.
- `main.js` handles navigation, project dialogs, theme switching and the Zürich clock.
- `terrain.js` draws the interactive Matterhorn using `assets/elevation.js`. The static version is in `assets/contours.svg`.
- `sibbork.html`, `sibbork.css` and `sibbork.js` define the [Mount Healy demo](https://krishvmehta.com/sibbork). Its 3D renderer and point selection live in `relief.js`. The demo loads independently of the homepage.
- `credits.html` lists the sources and licences for the terrain, artwork and fonts.
- `Krish-Mehta-CV.pdf` is the public CV. Keep private contact details out of any replacement.

## SIBBORK

Open the [terrain](https://krishvmehta.com/sibbork), [monthly climate](https://krishvmehta.com/sibbork?layer=climate&point=valley&year=2050&month=7&scenario=ssp585&adjust=1) or [forest simulation](https://krishvmehta.com/sibbork?layer=forest&year=2050&scenario=ssp585). Drag to rotate, tap to inspect a plot or tree, or use the arrow keys. Shift with the arrows moves the selection. Home resets the view. The URL tracks layer, map point or selected tree, sampling method, climate variable, year, pathway and month as applicable.

The overview uses a fixed Copernicus DEM. `healy-inputs.js` resolves SoilGrids and monthly climate records through precomputed nearest-centre maps. The elevation switch always uses the selected plot and the 8 km mean. `relief.js` draws the same sampled field in WebGL 2 and software. Its two-channel texture holds a normalized reading (−1 for a gap) and an edge mask. The legend scales to both sampling modes for the selected field and date.

`forest.js` displays precomputed annual SIBBORK output for one hectare at the Valley point. It loads the tree dataset on first use. Coordinates are metres east and south of the northwest corner. Each tree record contains x, y, height in metres, diameter at breast height in cm, and a species index. The biomass graph uses the same vertical scale for every pathway. Plot-level weather and soil settings are part of the saved run. The map's inspection controls do not rerun SIBBORK.

### Check the Explorer

```sh
node --test scripts/healy.test.mjs
node scripts/build.mjs
```

Review the light and dark themes at desktop and phone widths. Try a winter temperature, a missing soil pixel, the 2020/2021 transition, playback and tree selection. See the public [data and methods](https://krishvmehta.com/credits#sibbork) for source credits, resolutions and limitations.

### Regenerate the Datasets

The checked-in assets are sufficient for a normal build. New visits open the climate controls at July 2050 with the reference driver’s SSP5-8.5 pathway. To refresh them, use the SIBBORK Python environment with GDAL, rasterio, pyproj, SciPy, NumPy, requests, h5py, xarray and curl. Use an external cache. The first run retrieves public data, including many small byte ranges for climate, and can take a while. Reuse the cache to avoid downloading it again.

Use a clean checkout of [above-sibbork at b160bc5](https://github.com/KrishMehta/above-sibbork/tree/b160bc5897e03dd3beffd9f53854d43944bb7df2) for the soil imports. The stand launcher reads a local git archive at that commit and works in a temporary directory. Paths below are examples.

```sh
model=/path/to/above-sibbork
cache=/path/to/healy-cache
python scripts/prepare_healy.py "$cache"
PYTHONPATH="$model/source" python scripts/prepare_soil.py "$cache"
python scripts/prepare_climate.py --cache "$cache/months" --output "$cache/climate.json"
python scripts/prepare_stand.py "$model" "$cache" "$cache/stand.json"
for scenario in ssp126 ssp245 ssp370 ssp585
do
    python scripts/prepare_stand.py "$model" "$cache" "$cache/stand-$scenario.json" \
        --scenario "$scenario" --history "$cache/stand.json"
done
python scripts/pack_healy.py "$cache"
node --test scripts/healy.test.mjs
node scripts/build.mjs
```

The launch script configures a temporary copy of the option 8 climate driver for 1981 to 2100 on a 10 × 10 plot stand. It sets the scenario in the cache and future weather callback and supplies a repeatable seed sequence for mortality. The core simulator and species equations are unchanged. Every continuation checks all 960 months against the driver and requires identical 1981 to 2020 output. The public run uses a five-model World Bank NEX subset and POWER T2M. Keep the data, public methods and reference tests in sync when refreshing these inputs. Raw caches, simulator source, logs and HDF5 files stay outside the public build.

## Publishing

Push to `main` to update the portfolio at [krishvmehta.com](https://krishvmehta.com/). [Vercel](https://vercel.com/krishs-projects-cacf4ecf/krishvmehta-personal-portfolio/deployments) runs the explorer tests and builds `dist/` from the public pages, styles, scripts, CV and assets. A failed build leaves the previous deployment in place.

The [website repository](https://github.com/KrishMehta/krishvmehta.com) owns the domain, redirects, `robots.txt` and `sitemap.xml`. It routes portfolio requests to this project's production deployment. No files need to be copied to another repository. Update the sitemap there when adding an indexed page.

Keep private files, local data caches and the original CV outside the public build. Use `git revert` on `main` and push to undo a portfolio change.
