"""Rebuild the public Mount Healy samples. This optional step is separate from the website build.

Run with python scripts/prepare_healy.py /path/to/cache. Keep the cache outside
the site. Requires NumPy, rasterio, pyproj and curl. See credits.html for sources.
"""

import argparse
import base64
import concurrent.futures
import datetime as dt
import json
from pathlib import Path
import statistics
import subprocess
import textwrap

import numpy as np
from pyproj import Transformer
import rasterio
from rasterio.merge import merge
from rasterio.transform import from_origin
from rasterio.warp import reproject, Resampling

SIZE = 201
STEP = 40
HALF = STEP * (SIZE - 1) // 2
CRS = "+proj=aeqd +lat_0=63.755 +lon_0=-148.952 +datum=WGS84 +units=m +no_defs"
TRANSFORM = from_origin(-HALF - STEP/2, HALF + STEP/2, STEP, STEP)
COVER = "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N63W150_Map.tif"
CLAY = "https://files.isric.org/soilgrids/latest/data/clay/clay_0-5cm_mean/tileSG-003-013/tileSG-003-013_4-2.tif"


STARTS = [1995, 2021, 2041, 2061, 2081]
SCENARIOS = ["ssp245", "ssp585"]
API = "https://earthmaps.io/cmip6_downscaled/point/"
QUERY = "?models=7ModelAvg&scenarios=historical,ssp245,ssp585&vars=tasmax,tasmin"


def coordinates(x, y):
    lon, lat = Transformer.from_crs(CRS, 'EPSG:4326', always_xy=True).transform(x, y)
    return round(lat, 8), round(lon, 8)


def climate(cache, location):
    lat, lon = location
    target = cache / f"point_{lat}_{lon}.json"
    if not target.exists():
        print(f"Requesting {lat}, {lon}", flush=True)
        response = subprocess.run(
            ["curl", "-q", "--fail", "--silent", "--show-error", "--compressed",
             "--retry", "3", "--max-time", "150", f"{API}{lat}/{lon}{QUERY}"],
            check=True, capture_output=True,
        ).stdout
        parsed = json.loads(response)["7ModelAvg"]
    else:
        parsed = json.loads(target.read_bytes())["7ModelAvg"]

    def average(scenario, start):
        # The endpoint uses a 365-day calendar. Every displayed period needs
        # exactly 20 complete years. Refuse to silently accept missing data.
        days = parsed[scenario]
        date = dt.date(start, 1, 1)
        midpoints = []
        while date.year < start + 20:
            if (date.month, date.day) != (2, 29):
                day = days[date.isoformat()]
                low, high = day["tasmin"], day["tasmax"]
                if not -80 <= low <= high <= 60:
                    raise ValueError((location, scenario, date, low, high))
                midpoints.append((low + high) / 2)
            date += dt.timedelta(days=1)
        if len(midpoints) != 7300:
            raise ValueError("Unexpected number of days")
        return round(statistics.mean(midpoints), 4)

    values = {"historical": [average("historical", STARTS[0])]}
    for scenario in SCENARIOS:
        values[scenario] = [average(scenario, start) for start in STARTS[1:]]
    if not target.exists():
        target.write_bytes(response)
    print(f"{lat}, {lon}: {values}", flush=True)
    return values


def temperatures(cache):
    locations = [coordinates(x, y) for y in (HALF, 0, -HALF) for x in (-HALF, 0, HALF)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        data = list(pool.map(lambda point: climate(cache, point), locations))

    dataset = {
        "locations": locations,
        "units": "°C",
        "periods": [[start, start + 19] for start in STARTS],
        "historical": [sample["historical"][0] for sample in data],
    }
    for scenario in SCENARIOS:
        dataset[scenario] = [[p[scenario][i] for p in data] for i in range(len(STARTS) - 1)]
    return dataset


def fetch(cache, name, url):
    target = cache / name
    if not target.exists():
        partial = target.with_suffix(".part")
        subprocess.run(["curl", "-q", "-fsSL", "--retry", "2", "--max-time", "180",
                        url, "--output", str(partial)], check=True)
        partial.replace(target)
    return target


def resample(values, transform, method):
    result = np.full((SIZE, SIZE), np.nan, dtype=np.float32)
    reproject(values, result, src_transform=transform, src_crs="EPSG:4326",
              dst_transform=TRANSFORM, dst_crs=CRS, resampling=method, dst_nodata=np.nan)
    if not np.isfinite(result).all():
        raise ValueError("Source does not cover the requested terrain")
    return np.rint(result)


def terrain(cache):
    def tile(degrees):
        name = f"Copernicus_DSM_COG_10_N63_00_W{degrees}_00_DEM"
        url = f"https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/{name}/{name}.tif"
        return fetch(cache, f"w{degrees}.tif", url)

    bounds = (-149.05, 63.70, -148.85, 63.81)
    # Merge on the original pixel grid before interpolating across the seam.
    with rasterio.open(tile(150)) as west, rasterio.open(tile(149)) as east:
        w = west.window(*bounds).round_offsets().round_lengths()
        dem, transform = merge([west, east], bounds=west.window_bounds(w))
    height = resample(dem[0], transform, Resampling.bilinear)
    with rasterio.open(fetch(cache, "cover.tif", COVER)) as src:
        window = src.window(*bounds).round_offsets().round_lengths()
        cover = src.read(1, window=window)
        if np.any(cover == 0):
            raise ValueError("Unexpected WorldCover gaps")
        # Fraction of the footprint classified as trees, not canopy density.
        trees = resample((cover == 10).astype(np.float32) * 100,
                         src.window_transform(window), Resampling.average)

    with rasterio.open(fetch(cache, "clay.tif", CLAY)) as src:
        axis = np.arange(-HALF, HALF + STEP, STEP)
        x, y = Transformer.from_crs(CRS, src.crs, always_xy=True).transform(*np.meshgrid(axis, -axis))
        u, v = ~src.transform * (x, y)
        if u.min() < 0 or u.max() >= src.width or v.min() < 0 or v.max() >= src.height:
            raise ValueError("Missing SoilGrids tile")
        clay = src.read(1, masked=True)[v.astype(int), u.astype(int)]
        if not (0 < clay.min() <= clay.max() < 255):
            raise ValueError("Clay content does not fit in a byte")
        clay = clay.filled(255)  # Missing prediction, distinct from zero.
    return height.astype("<u2"), clay.astype("u1"), trees.astype("u1")


def encode(array):
    encoded = base64.b64encode(array.tobytes()).decode("ascii")
    return " +\n    ".join(json.dumps(row) for row in textwrap.wrap(encoded, 112))


def main(cache):
    cache.mkdir(exist_ok=True, parents=True)
    height, clay, trees = terrain(cache)
    temperature = temperatures(cache)
    climate = {k: temperature[k] for k in ("periods", "historical", "ssp245", "ssp585")}
    script = f"""// Mount Healy, Alaska. Generated by scripts/prepare_healy.py. See credits.html#sibbork.
// North to south. Heights in metres (little-endian), clay in g/kg (255 missing), tree area in %.
const healy = {{
  size: {SIZE}, spacing: {STEP},
  climate: {json.dumps(climate)},
  height: {encode(height)},
  clay: {encode(clay)},
  trees: {encode(trees)}
}};
"""
    target = Path(__file__).resolve().parents[1] / "assets" / "healy.js"
    target.write_text(script, encoding="utf-8")
    print(f"Prepared {target} ({len(script)} bytes)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    main(parser.parse_args().cache)
