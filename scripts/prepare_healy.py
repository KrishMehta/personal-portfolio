"""Prepare Mount Healy terrain, weather and native climate-cell lookups.

Run with python scripts/prepare_healy.py /path/to/cache before preparing the
stand. Keep raw inputs outside the site. Requires NumPy, rasterio, pyproj,
SciPy and curl. Rebuild the other datasets separately (see README).
"""
import argparse
import base64
import calendar
import json
import statistics
import subprocess
from pathlib import Path

import numpy as np
import rasterio
from pyproj import Transformer
from rasterio.merge import merge
from rasterio.transform import from_origin
from rasterio.warp import reproject, Resampling
from scipy.spatial import cKDTree

SIZE = 201
STEP = 40
HALF = STEP * (SIZE - 1) // 2
CRS = "+proj=aeqd +lat_0=63.755 +lon_0=-148.952 +datum=WGS84 +units=m +no_defs"
TRANSFORM = from_origin(-HALF - STEP / 2, HALF + STEP / 2, STEP, STEP)

# Latitude, longitude. Order is also the order of the series in the data files.
MERRA = [(64, -148.75), (63.5, -148.75)]
NEX = [(lat, lon) for lat in (63.875, 63.625) for lon in (-149.125, -148.875)]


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
    return height.astype("<u2")


def xyz(lat, lon):
    """Chord distance on a unit sphere preserves the great-circle ordering."""
    phi, theta = np.radians(lat), np.radians(lon)
    return np.column_stack((np.cos(phi) * np.cos(theta), np.cos(phi) * np.sin(theta), np.sin(phi)))


def assignments(cells):
    offsets = np.arange(-HALF, HALF + STEP, STEP)
    xy = np.meshgrid(offsets, -offsets)
    lon, lat = Transformer.from_crs(CRS, "EPSG:4326", always_xy=True).transform(*xy)
    _, indices = cKDTree(xyz(*zip(*cells))).query(xyz(lat.ravel(), lon.ravel()))
    if len(set(indices)) != len(cells):
        raise ValueError("Unexpected climate coverage")
    return base64.b64encode(indices.astype("u1").tobytes()).decode("ascii")


def weather(cache, lat, lon):
    base = "https://power.larc.nasa.gov/api/temporal"
    loc = f"longitude={lon}&latitude={lat}&format=JSON"
    fetch(cache, f"cloud-{lat}.json",
          f"{base}/climatology/point?parameters=CLOUD_AMT&community=RE&{loc}")
    raw = fetch(cache, f"met-{lat}.json",
                f"{base}/daily/point?parameters=T2M,PRECTOTCORR&community=AG&{loc}"
                "&start=19810101&end=20201231&time-standard=UTC")

    data = json.loads(raw.read_bytes())
    assert data["geometry"]["coordinates"][:2] == [lon, lat]
    assert data["header"]["time_standard"] == "UTC"
    assert data["parameters"]["PRECTOTCORR"]["units"] == "mm/day"
    assert data["parameters"]["T2M"]["units"] == "C"

    values = data["properties"]["parameter"]
    months = []
    for year in range(1981, 2021):
        for month in range(1, 13):
            days = [f"{year}{month:02}{d:02}"
                    for d in range(1, calendar.monthrange(year, month)[1] + 1)]
            temperatures = [values["T2M"][d] for d in days]
            precipitation = [values["PRECTOTCORR"][d] for d in days]
            if not (-100 < min(temperatures) <= max(temperatures) < 60 and min(precipitation) >= 0):
                raise ValueError(f"Missing weather data for {lat} {month}/{year}")

            # Match projection columns but don't invent a historical ensemble spread.
            months.append([round(statistics.mean(temperatures), 4), None,
                           round(sum(precipitation) / 10, 4), None])
    return months


def main(cache):
    cache.mkdir(exist_ok=True, parents=True)
    height = terrain(cache)
    data = dict(size=SIZE, spacing=STEP, height=base64.b64encode(height.tobytes()).decode("ascii"),
                historical=dict(cells=MERRA, ids=assignments(MERRA),
                                series=[weather(cache, *cell) for cell in MERRA]),
                future=dict(cells=NEX, ids=assignments(NEX)))

    target = Path(__file__).resolve().parents[1] / "assets" / "healy.js"
    target.write_text("// Generated by scripts/prepare_healy.py. See credits.html#sibbork.\n"
                      "const healy = " + json.dumps(data, separators=(",", ":")) + ";\n")
    print(f"{target.name}: {height.min()} to {height.max()} m, mean {height.mean():.3f} m")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    main(parser.parse_args().cache)
