"""Replay one hectare of SIBBORK for the Mount Healy interactive.

Use the SIBBORK Python environment with rasterio, NumPy and GDAL installed.
Run after preparing the public terrain, climate and soil inputs, e.g.

    python scripts/prepare_stand.py /path/to/above-sibbork /path/to/cache stand.json

    python scripts/prepare_stand.py /path/to/above-sibbork /path/to/cache \
        stand-ssp245.json --scenario ssp245 --history stand.json

The cache must contain w149.tif, met-63.5.json, cloud-63.5.json and
stand/soilgrids_*.json. Projections also require climate.json with the
same monthly ensembles used by the map. No research site caches are used.
The simulator and its HDF5 output stay in a temporary directory.

One bare-start realization, 1981 through 2020, no spin-up. Each requested
pathway continues that same run through 2100, exporting just 2021-2100. Four stem slots
per 10 m cell, six enabled taxa, site index 4, 3D light, permafrost, growth,
regeneration and mortality follow the reference driver. Both live stem counts
and stand totals describe the same end-of-year DBH records. This example
uses gridded environmental inputs and does not reconstruct an observed forest.
"""
import argparse
import json
import os
import random
import re
import runpy
import subprocess
import sys
from datetime import date, timedelta
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from zipfile import ZipFile

import h5py
import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import reproject, Resampling

COMMIT = "b160bc5897e03dd3beffd9f53854d43944bb7df2"
TEMPLATE = "driver_latest_nfi777611_krish_climate.py"
CRS = "+proj=aeqd +lat_0=63.755 +lon_0=-148.952 +datum=WGS84 +units=m +no_defs"
DEM = "healy.tif"
SIDE, STEP = 10, 10
START, STOP = 1981, 2020
FUTURE_END = 2100
SCENARIOS = ("ssp126", "ssp245", "ssp370", "ssp585")
MODEL_COUNT = 5


def terrain(cache):
    # Resample Copernicus GLO-30 directly around row 154, column 178 of
    # the 201 by 201 overview. The resulting cells are spaced 10 m apart.
    x, y = (178 - 100) * 40, (100 - 154) * 40
    transform = from_origin(x - 50, y + 50, STEP, STEP)
    grid = np.full((SIDE, SIDE), np.nan, dtype=np.float32)
    with rasterio.open(cache / "w149.tif") as src:
        reproject(rasterio.band(src, 1), grid, dst_crs=CRS,
                  dst_transform=transform, resampling=Resampling.bilinear, dst_nodata=np.nan)
    if not np.isfinite(grid).all():
        raise ValueError("The public elevation raster does not cover the entire stand")

    with rasterio.open(DEM, "w", driver="GTiff", count=1, width=SIDE, height=SIDE,
                       dtype="float32", transform=transform, crs=CRS, nodata=np.nan) as dest:
        dest.write(grid, 1)


def climate(cache):
    from matplotlib.dates import date2num

    def fields(filename):
        data = json.loads((cache / filename).read_bytes())
        if data["geometry"]["coordinates"][:2] != [-148.75, 63.5]:
            raise ValueError(f"Unexpected NASA POWER grid point in {filename}")
        return data["properties"]["parameter"]

    # Match the reference DPT columns. POWER PRECTOTCORR is given in mm/day.
    met = fields("met-63.5.json")
    start = date(START, 1, 1)
    days = (date(STOP + 1, 1, 1) - start).days
    daily = np.empty((days, 3))
    for i in range(days):
        day = start + timedelta(days=i)
        key = day.strftime("%Y%m%d")
        daily[i] = date2num(day), met["PRECTOTCORR"][key] / 10, met["T2M"][key]
    if not np.isfinite(daily).all() or daily[:, 1].min() < 0 or daily[:, 2].min() < -100:
        raise ValueError("Invalid or missing daily MERRA-2 forcing")

    # Fixed 2001-2025 SYN1deg climatology, with percent converted to fraction.
    clouds = fields("cloud-63.5.json")["CLOUD_AMT"]
    fractions = [clouds[m] / 100 for m in "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()]
    if not all(0 <= f <= 1 for f in fractions):
        raise ValueError("Invalid cloud fraction")
    return daily, fractions


def build_site_cache(cache):
    import utils

    daily, cloud = climate(cache)
    site = Path(utils.get_site_cache())
    site.mkdir()

    for key in ("merra2", "soilgrids", "cloudiness"):
        tiles = utils._tiles_for_dem_cache_dataset(DEM, key)
        jobs, _, _ = utils.named_tiles_for_dem(DEM, tiles)
        if key == "soilgrids":
            if len(jobs) != 4:
                raise ValueError("Expected four SoilGrids windows")
        elif len(jobs) != 1 or tuple(jobs[0][:2]) != (63.5, -148.75):
            raise ValueError(f"Unexpected {key} grid assignment")

        for _, _, lat, lon in jobs:
            path = Path(utils._fixed_dem_cache_path(site, key, lat, lon))
            if key == "merra2":
                np.save(path, daily)
            else:
                # utils.load_json expects a JSON-encoded string containing JSON.
                payload = ((cache / "stand" / path.name).read_text() if key == "soilgrids"
                           else json.dumps({"nasa_cld_amt": cloud}))
                path.write_text(json.dumps(payload))


def projection_cache(cache, scenario):
    """Write only the valley's cache, using the same four-decimal climate fields as the map."""
    import pandas as pd
    import xarray as xr

    import cmip6
    import utils

    tiles = utils.get_cmip6_tiles_for_dem(DEM)
    if len(tiles) != 1 or tuple(tiles[0]) != (63.625, -148.875):
        raise ValueError(f"Unexpected CMIP6 grid assignment {tiles}")
    records, _, _ = utils.named_tiles_for_dem(DEM, tiles)
    _, _, lat, lon = records[0]

    data = json.loads((cache / "climate.json").read_bytes())
    rows = np.asarray(data[scenario][3], dtype=float)  # SE of the map's four cells
    if rows.shape != (960, 4) or not np.isfinite(rows).all() or (rows[:, 1:] < 0).any():
        raise ValueError(f"Invalid {scenario} monthly statistics")

    fields = ("tas", "tas_std", "pr", "pr_std")
    ds = xr.Dataset({name: ("time", row, {"units": unit})
                     for name, row, unit in zip(fields, rows.T, ("degC", "degC", "cm", "cm"))},
                    coords={"time": pd.date_range("2021-01-01", periods=960, freq="MS")})
    ds["model_count"] = ("time", np.full(960, MODEL_COUNT, dtype=np.int16))
    cmip6.validate_site_dataset(ds, STOP + 1, FUTURE_END + 1)

    path = cmip6.site_cache_path(utils.get_site_cache(), scenario.upper(), lat, lon,
                                 STOP + 1, FUTURE_END + 1)
    path.parent.mkdir(parents=True)
    ds.to_netcdf(path, engine="scipy")
    return rows


def simulate(source, scenario):
    # Set the driver date range and DEM in a temporary copy.
    text = (source / TEMPLATE).read_text()
    settings = {"DEM_file_path": str(Path(DEM).resolve()), "SIM_START_YEAR": START,
                "SIM_STOP_YEAR": FUTURE_END if scenario else STOP}
    if scenario:
        settings["CMIP6_SCENARIO"] = scenario.upper()
        # Option 8's callback hardcodes a scenario independently of the cache
        # inventory. Bind the callback to the same setting as the inventory.
        text, count = re.subn(r'(return lambda x: return_annual_future_weather_function.*?scenario=)"SSP585"',
                              r'\1CMIP6_SCENARIO', text)
        if count != 1:
            raise ValueError("Expected one future-weather scenario callback")
    else:
        # No projections are needed for a run ending in 2020.
        settings["CMIP6_TILE_RECORDS"] = ()

    for name, value in settings.items():
        text, count = re.subn(rf"^{name}\s*=.*$", lambda _: f"{name} = {value!r}",
                              text, flags=re.MULTILINE)
        if count != 1:
            raise ValueError(f"Expected one driver assignment for {name}")
    Path("stand.py").write_text(text)

    # Even with CLIMATE_RANDOM disabled, the simulator reseeds NumPy from
    # entropy each year before mortality. Supply a reproducible sequence for
    # those seed(None) calls only. Preserve all explicit seeds and equations.
    seeds, original_seed = random.Random(0), np.random.seed

    def repeatable(value=None):
        original_seed(seeds.getrandbits(32) if value is None else value)

    script = str(source / "sibbork.py")
    with patch.object(np.random, "seed", repeatable), \
         patch.object(sys, "argv", [script, "stand.py", "stand.h5"]):
        return runpy.run_path(script, run_name="__main__")["driver"]


def summarize(driver):
    import hdf_analysis

    x0, y0 = driver["north_west_corner_coordinates"]
    names = driver["species_code_to_name"]
    frames = []
    prior = 0

    with h5py.File("stand.h5", "r") as f:
        for year in range(START, driver["sim_stop_year"] + 1):
            key = str(year)
            dbh = f["DBH"][key][:].ravel()
            codes = f["SpeciesCode"][key][:].ravel()
            positions = hdf_analysis.compute_combined_stem_map(f, driver, year=year)

            trees = []
            basal = biomass = recruits = 0

            # Use live, post-regeneration DBH for all properties. The separate
            # HDF5 BasalArea and Biomass groups refer to earlier in the step.
            for i in np.flatnonzero(dbh > 0):
                east, north, _, born = positions[i]
                x, y = float(east - x0), float(y0 - north)
                code = int(codes[i])
                species = driver["species"][names[code]]
                d = float(dbh[i])
                height = species["TREE_HEIGHT_EQUATION"](d)
                basal += species["BASAL_AREA_EQUATION"](d)
                biomass += species["BIOMASS_EQUATION"](d)
                recruits += int(born == year)
                if not (0 <= x < 100 and 0 <= y < 100 and height > 0 and 0 <= code < len(names)):
                    raise ValueError(f"Invalid tree in {year}")

                # Metres east and south of NW corner, height in m, diameter
                # at breast height in cm, zero-based index into species.
                trees.append([round(x, 2), round(y, 2), round(height, 2), round(d, 3), code])

            stems = len(trees)
            if not np.isfinite(dbh).all() or stems > prior + recruits:
                raise ValueError(f"Invalid live stem accounting in {year}")

            frames.append(dict(year=year, stems=stems, recruits=recruits,
                               deaths=prior + recruits - stems,
                               basalArea=round(basal, 5), biomassKg=round(biomass, 2),
                               gdd=round(float(f["DegreeDays"][key][:].mean()), 2), trees=trees))
            prior = stems

    return dict(lat=round(driver["LAT"], 8), lon=round(driver["LON"], 8), side=SIDE, step=STEP,
                elevation=driver["DEM_mat"].round(2).ravel().tolist(), species=names, frames=frames)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repository", type=Path, help="Local git checkout of above-sibbork")
    parser.add_argument("cache", type=Path, help="Public input files")
    parser.add_argument("output", type=Path, help="Destination JSON")
    parser.add_argument("--scenario", choices=SCENARIOS,
                        help="Continue the historical run through 2100")
    parser.add_argument("--history", type=Path,
                        help="Baseline JSON to verify the historical trajectory")
    args = parser.parse_args()

    if bool(args.scenario) != bool(args.history):
        parser.error("Use --scenario and --history together")
    if args.history and args.history.resolve() == args.output.resolve():
        parser.error("The historical and projection files must be separate")

    cache = args.cache.resolve()
    archive = subprocess.check_output(["git", "-C", str(args.repository), "archive",
                                       "--format=zip", COMMIT, "source"])
    origin = Path.cwd()

    with TemporaryDirectory(prefix="healy-") as directory:
        root = Path(directory)
        with ZipFile(BytesIO(archive)) as zipped:
            zipped.extractall(root)

        source = root / "source"
        sys.path[:0] = [str(root), str(source)]
        os.environ.update(NUMBA_NUM_THREADS="1", NUMBA_CACHE_DIR=str(root / "jit"),
                          MPLCONFIGDIR=str(root / "mpl"))

        try:
            os.chdir(root)
            terrain(cache)
            build_site_cache(cache)
            if args.scenario:
                forcing = projection_cache(cache, args.scenario)
            driver = simulate(source, args.scenario)

            if args.scenario:
                # Ensure the actual driver loaded the requested scenario and
                # that its monthly statistics match the input cell exactly.
                for year in range(STOP + 1, FUTURE_END + 1):
                    offset = (year - 2021) * 12
                    expected = forcing[offset:offset + 12]
                    values = driver["return_annual_future_weather_function"](year)
                    for i, field in enumerate(values):
                        if not np.all(field == expected[:, i, None, None]):
                            raise ValueError(f"Driver forcing mismatch in {year}")
            result = summarize(driver)
        finally:
            os.chdir(origin)

    if args.scenario:
        count = STOP - START + 1
        if dict(result, frames=result["frames"][:count]) != json.loads(args.history.read_bytes()):
            raise ValueError("The historical trajectory does not match the reference run")
        result = {"scenario": args.scenario, "frames": result["frames"][count:]}

    args.output.write_text(json.dumps(result, separators=(",", ":"), allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
