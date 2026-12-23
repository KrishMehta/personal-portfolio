"""Build Mount Healy soil inputs with the reference SIBBORK preprocessing code.

Use the SIBBORK Python environment (including GDAL, rasterio and SciPy) and a
clean checkout of https://github.com/KrishMehta/above-sibbork at b160bc5.
Run from the portfolio root, keeping inputs and scratch files outside the site.

    PYTHONPATH=/path/to/above-sibbork/source python scripts/prepare_soil.py /tmp/healy

This writes /tmp/healy/soil.json and four stand inputs under /tmp/healy/stand.
The first run downloads WGS84 windows from ISRIC. Reuse the same cache to
rebuild offline. No credentials or research-site files are needed.

Sources and methods
  ISRIC SoilGrids v2 (https://docs.isric.org/globaldata/soilgrids/, CC BY 4.0)
  via https://maps.isric.org/mapserv. The reference code requests mean bdod,
  cec, clay, sand, silt, soc, wv0033 and wv1500 at six depth intervals in cm
  (0 to 5, 5 to 15, 15 to 30, 30 to 60, 60 to 100, 100 to 200). It samples
  the resulting rasters at SIBBORK's 1/480 degree geographic tile centres.
  Bedrock uses BDRICM and BDTICM from the legacy SoilGrids 2017 archive
  https://files.isric.org/soilgrids/former/2017-03-10/data/.

  ids contains zero-based tile indices in row-major order for 201 by 201
  DEM pixels, north to south and west to east. The model assigns each pixel
  to its nearest centre on the unit sphere. centres gives latitude, longitude
  in WGS84 degrees. All five soil arrays are indexed by tile.

  clay and sand are top 0 to 5 cm mass percentages. fc and wp are O-horizon
  field capacity and wilting point (volumetric water percentages). The model
  chooses this layer from the largest change in organic carbon down the profile
  and derives both quantities from its clay and sand. The driver uses these
  texture estimates for FC and WP, independently of the wv0033/wv1500 values.
  bedrock is the model's A-horizon depth (BDRICM, metres, capped at 2 m).
  site uses the same quantities sampled at the DEM centre from the same WCS
  windows to illustrate a spatially uniform input, without a REST request.
  Nulls mark unavailable v2 estimates. The 2017 bedrock is independent.
"""
import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
from rasterio.transform import from_origin

import fetch_soilgrids as sg
import utils

GRID_CRS = "+proj=aeqd +lat_0=63.755 +lon_0=-148.952 +datum=WGS84 +units=m +no_defs"


def grid_file(cache, name, size, step, x=0, y=0):
    """Construct just the DEM georeferencing used by the model's mapping code."""
    cache.mkdir(parents=True, exist_ok=True)
    dem = str(cache / f"{name}-georef.tif")
    half = step * size / 2
    with rasterio.open(dem, "w", driver="GTiff", width=size, height=size,
                       count=1, dtype="uint8", crs=GRID_CRS,
                       transform=from_origin(x - half, y + half, step, step)) as dest:
        dest.write(np.zeros((size, size), dtype=np.uint8), 1)
    return dem


def healy_grid(cache):
    dem = grid_file(cache, "healy", 201, 40)
    tiles = utils.get_soilgrids_tiles_for_dem(dem)
    ids = utils.get_nearest_tile_index_map(dem, tiles)
    center = utils.get_dem_center_lat_lon(dem)
    assert np.allclose(center, (63.755, -148.952))
    return tiles, ids, center


def download_v2(cache, bounds):
    """Cache exact WCS GeoTIFFs before parsing, so a transient error is cheap."""
    south, north, west, east = bounds

    def get(job):
        prop, depth = job
        path = cache / f"{prop}-{depth}.tif"
        if not path.is_file():
            payload = sg._download_wcs_bytes(prop, depth, west, east, south, north)
            path.write_bytes(payload)
        return path

    layers = {prop: {} for prop in sg.V2_PROPERTIES}
    jobs = [(p, d) for p in layers for d in sg.V2_DEPTH_LABELS]
    with ThreadPoolExecutor(max_workers=4) as pool:
        for (prop, depth), path in zip(jobs, pool.map(get, jobs)):
            layers[prop][depth] = sg._read_geotiff_bytes(path.read_bytes())
    return layers


def download_bedrock(cache, bounds):
    """Use GDAL HTTP range reads on the two public 2017 bedrock rasters."""
    file = cache / "bedrock.npz"
    if not file.exists():
        data = sg.fetch_bedrock_window(*bounds, soilgrids_folder=str(cache))
        parts = {}
        for k, (arr, transform, nodata) in data.items():
            parts[k] = arr
            parts[k + "_transform"] = transform
            parts[k + "_nodata"] = np.nan if nodata is None else nodata
        np.savez(file, **parts)

    with np.load(file, allow_pickle=False) as f:
        return {k: (f[k], tuple(f[k + "_transform"]), f[k + "_nodata"].item())
                for k in ("bdricm", "bdticm")}


def soil_windows(cache, tiles):
    bounds = sg._window_bounds_for_points(*zip(*tiles))
    with ThreadPoolExecutor(max_workers=2) as pool:
        v2 = pool.submit(download_v2, cache, bounds)
        rock = pool.submit(download_bedrock, cache, bounds)
        return v2.result(), rock.result()


def sample(point, windows):
    v2, bedrock = windows
    layers = sg._layers_from_window_sample(*point, v2)
    depths = sg._bedrock_from_window_sample(*point, bedrock)
    return sg._parameters_from_v2_layers(layers, *depths)


def write_stand(out, cache, windows):
    """Export four reference-format soil records around the 100 m forest plot."""
    out.mkdir(parents=True, exist_ok=True)

    # This is the same one-hectare window as prepare_stand.py, around
    # row 154 and column 178 of the overview at 40 m spacing.
    x, y = (178 - 100) * 40, (100 - 154) * 40
    dem = grid_file(cache, "stand", 10, 10, x, y)
    tiles = utils.get_soilgrids_tiles_for_dem(dem)
    assert len(tiles) == 4

    for lat, lon in tiles:
        params = sample((lat, lon), windows)
        dest = out / f"soilgrids_{utils.coordinate_to_string(lat, lon)}.json"
        dest.write_text(json.dumps(params, indent=2, allow_nan=False) + "\n")


def display_values(point, windows):
    """Extract the variables used by driver_latest_nfi777611_krish_climate."""
    v2, bedrock = windows
    layers = sg._layers_from_window_sample(*point, v2)
    depths = sg._bedrock_from_window_sample(*point, bedrock)

    # WCS encodes some missing pixels as zero throughout every v2 layer.
    # A zero bulk density makes the reference water-content formula undefined.
    if all(x in (None, 0) for prop in layers.values() for x in prop.values()):
        return dict(clay=None, sand=None, fc=None, wp=None, bedrock=round(depths[0], 2))

    params = sg._parameters_from_v2_layers(layers, *depths)
    return {
        "clay": params["clay_percent"][0],
        "sand": params["sand_percent"][0],
        "fc": round(float(params["o_horizon_fc"]), 5),
        "wp": round(float(params["o_horizon_wp"]), 5),
        "bedrock": round(params["a_horizon_depth"], 2)
    }


def prepare_soil(cache, *, stand_dir=None):
    """Return JSON-ready data. Optionally write full stand inputs for SIBBORK."""
    cache = Path(cache) / "healy-soil-b160bc5"
    tiles, ids, center = healy_grid(cache)
    windows = soil_windows(cache, tiles)
    if stand_dir is not None:
        write_stand(Path(stand_dir), cache, windows)

    site = display_values(center, windows)
    samples = [display_values(point, windows) for point in tiles]
    return {
        "ids": ids.ravel().tolist(),
        "centres": np.round(tiles, 8).tolist(),
        **{key: [s[key] for s in samples] for key in site},
        "site": site
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("cache", type=Path)
    folder = parser.parse_args().cache

    soil = prepare_soil(folder, stand_dir=folder / "stand")
    out = folder / "soil.json"
    out.write_text(json.dumps(soil, allow_nan=False, separators=(",", ":")) + "\n")
    print(f"{out} contains {len(soil['centres'])} centres, "
          f"{soil['clay'].count(None)} without v2 coverage")
