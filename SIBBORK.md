# SIBBORK at Mount Healy

The [Mount Healy explorer](https://krishvmehta.com/sibbork) compares terrain, climate and soil inputs across an 8 × 8 km area. The [forest view](https://krishvmehta.com/sibbork?layer=forest&year=2050&scenario=ssp585) replays a precomputed SIBBORK simulation of one hectare in the valley. Changing the map controls does not rerun the model.

![Simulated valley forest in 2050 under SSP5-8.5 with 307 live trees](docs/images/forest.png)

## Explore the Map

Drag to rotate the terrain or use the arrow keys. Tap a plot or tree to inspect it. Hold Shift and use the arrows to move the selection. Press Home to reset the view.

Open the [monthly climate view](https://krishvmehta.com/sibbork?layer=climate&point=valley&year=2050&month=7&scenario=ssp585&adjust=1) to compare site-centre and per-pixel readings. The climate controls default to July 2050 and the reference driver’s SSP5-8.5 pathway. The URL stores the layer, point or tree, sampling method, variable, year, pathway, month and elevation adjustment where applicable.

## Data and Rendering

- [`healy-inputs.js`](healy-inputs.js) uses precomputed nearest-centre maps to select SoilGrids and monthly climate records. The Copernicus elevation grid stays fixed. Both sampling modes use the selected plot’s height and the mean elevation of the 8 km square for the temperature adjustment.
- [`relief.js`](relief.js) renders the same field in WebGL 2 and software. The two texture channels store the normalised reading (−1 for missing data) and the edge mask. The legend covers both sampling modes for the selected field and date.
- [`forest.js`](forest.js) draws the saved annual records. The explorer loads the tree data when the forest view first opens. Each record gives the distance east and south of the northwest corner (m), height (m), diameter at breast height (cm) and species index. The biomass graph uses the same vertical scale for all four pathways.

The [data and methods](https://krishvmehta.com/credits#sibbork) describe the sources, resolutions and limitations. The model starts on bare ground in 1981. The replay represents one simulation with saved weather and soil inputs.

## Check the Explorer

Use the [portfolio preview](README.md#preview) and run the reference tests.

```sh
node --test scripts/healy.test.mjs
```

Check both themes on desktop and phone. Compare a winter temperature, a missing soil pixel and the change from historical data in 2020 to projections in 2021. Try playback and tree selection in the forest view.

## Regenerate the Datasets

The demo, tests and build use the data in [`assets/`](assets/). Regenerating the soil inputs and forest replay requires access to the private `above-sibbork` repository. Use a clean checkout at `b160bc5897e03dd3beffd9f53854d43944bb7df2` for the soil imports and the simulator.

Install `curl` and use the SIBBORK Python environment with GDAL, rasterio, pyproj, SciPy, NumPy, requests, h5py, pandas, Matplotlib and xarray.

Set the paths below and run the commands from the portfolio root. Keep the cache outside the repository. The first run downloads public data, including many small byte ranges for climate. Reuse the cache on later runs.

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

[`prepare_stand.py`](scripts/prepare_stand.py) reads a local Git archive at `b160bc5` and configures a temporary copy of the option 8 climate driver for 100 plots (10 × 10). It sets the scenario in the cache and the future weather callback, then supplies a repeatable seed sequence for mortality. The simulator and species equations stay unchanged.

The historical run covers 1981 through 2020. Each scenario run covers 1981 through 2100 and checks the shared history and all 960 projected months against the driver. The public run uses POWER T2M and a five-model subset of the World Bank NEX data.

[`prepare_healy.py`](scripts/prepare_healy.py) writes `assets/healy.js`. [`pack_healy.py`](scripts/pack_healy.py) writes `assets/healy-soil.js`, `assets/healy-climate.js` and `assets/healy-forest.js`. Keep the [public methods](credits.html#sibbork) and [reference tests](scripts/healy.test.mjs) in sync with the data. Keep raw caches, logs, simulator source and HDF5 files outside the public build.
