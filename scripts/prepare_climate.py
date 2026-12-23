"""Build the Mount Healy climate input from public World Bank CCKP monthly NEX data.

Requires Python 3.10+, requests, h5py, numpy and scipy. Run once outside the
frontend build and keep the local cache. A fresh run reads about 445 MB in
small S3 byte ranges. Paths are relative to the current working directory.

The output for each SSP is indexed by cell (NW, NE, SW, SE), then month
(2021-01 through 2100-12). Each row contains temperature median and population
standard deviation (°C), then the same statistics for precipitation (cm/month).
NEX was regridded by CCKP. We bilinearly interpolate the CCKP monthly values
at the four NEX cell centers before aggregating the five model runs.

Sources:
https://worldbank.github.io/climateknowledgeportal/README.html
https://doi.org/10.7917/OFSG3345
https://doi.org/10.1038/s41597-022-01393-4
https://wcrp-cmip.github.io/CMIP6_CVs/docs/CMIP6_source_id_licenses.html
"""
import argparse
import datetime
import io
import json
import struct
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import h5py
import numpy as np
import requests
from requests.adapters import HTTPAdapter, Retry
from scipy.io import netcdf_file

MODELS = ("access_cm2", "canesm5", "ec_earth3", "miroc6", "mpi_esm1_2_lr")
SCENARIOS = ("ssp126", "ssp245", "ssp370", "ssp585")
CELLS = [(63.875, -149.125), (63.875, -148.875),
         (63.625, -149.125), (63.625, -148.875)]

# The source is south to north, west to east. These 3 x 3 points bracket CELLS.
LAT = [63.5, 63.75, 64.0]
LON = [-149.25, -149.0, -148.75]
ROWS, COLS = 721, 1440
ROW, COL = 614, 123
MONTHS = 80 * 12
TOTAL = 86 * 12
SKIP = TOTAL - MONTHS
BLOCK = 24
THREAD = threading.local()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fetch(url, begin, size):
    """Read only the requested bytes. Never accept a full multi-GB object."""
    if not hasattr(THREAD, "session"):
        retry = Retry(total=5, backoff_factor=1.5, status_forcelist=[429, 500, 502, 503, 504])
        THREAD.session = requests.Session()
        THREAD.session.mount("https://", HTTPAdapter(max_retries=retry))

    end = begin + size - 1
    with THREAD.session.get(url, headers={"Range": f"bytes={begin}-{end}"},
                            timeout=(15, 45), stream=True) as response:
        response.raise_for_status()
        span = response.headers.get("Content-Range", "")
        require(response.status_code == 206 and span.startswith(f"bytes {begin}-{end}/"),
                f"Range request failed for {url}")
        data = response.content
        require(len(data) == size, f"Incomplete response for {url}")
        return data, int(span.split("/")[-1])


class MetadataReader(io.RawIOBase):
    """Expose HDF5 header and chunk offsets to h5py without fetching rasters."""
    def __init__(self, url, header, length):
        self.url, self.length = url, length
        self.header, self.position = header, 0
        self.seen = {}

    def seek(self, offset, whence=0):
        self.position = offset + (0, self.position, self.length)[whence]
        return self.position

    def tell(self):
        return self.position

    def readinto(self, buffer):
        size = len(buffer)
        require(size < 131072, "Unexpectedly large HDF5 metadata block")
        if self.position + size <= len(self.header):
            buffer[:] = self.header[self.position:self.position + size]
        else:
            span = self.position, size
            if span not in self.seen:
                self.seen[span] = fetch(self.url, self.position, size)[0]
            buffer[:] = self.seen[span]
        self.position += size
        return size


def verify_date(value, index):
    date = datetime.date(1850, 1, 1) + datetime.timedelta(days=int(value))
    require((date.year, date.month) == (2015 + index // 12, index % 12 + 1),
            f"Unexpected source date {date} for month {index}")


def verify_metadata(variables, labels, model, scenario, var, name, hdf):
    def attrs(v):
        return v.attrs if hdf else v._attributes

    t = attrs(variables["time"])
    require(t["units"].startswith(b"days since 1850-01-01") and t["calendar"] == b"gregorian",
            "Expected Gregorian dates relative to 1850")

    for key, expected in {"scenario": scenario, "model": model, "variant": "r1i1p1f1",
                          "aggregation": "monthly", "variable": var}.items():
        require(labels[f"wb_{key}_label"] == expected.encode(), f"Unexpected {key} for {name}")

    values = attrs(variables[name])
    units, calc = (b"degC", b"avg") if var == "tas" else (b"mm", b"sum")
    require(values["units"] == units and values["calculation"] == calc,
            f"Wrong units or monthly aggregation for {name}")

    require(np.array_equal(variables["lat"][ROW:ROW + 3], LAT)
            and np.array_equal(variables["lon"][COL:COL + 3], LON),
            "Source coordinates changed")
    centers = [((LAT[i] + LAT[i + 1]) / 2, (LON[j] + LON[j + 1]) / 2)
               for i in (1, 0) for j in (0, 1)]
    require(centers == CELLS, "Source no longer brackets the four NEX cell centers")


def locate(model, scenario, var):
    """Locate each month's raster in either of CCKP's uncompressed layouts."""
    model = model.replace("_", "-")
    member = f"{model}-r1i1p1f1-{scenario}"
    name = f"timeseries-{var}-monthly-mean"
    url = (f"https://wbg-cckp.s3.amazonaws.com/data/cmip6-x0.25/{var}/{member}/"
           f"{name}_cmip6-x0.25_{member}_timeseries_mean_2015-2100.nc")
    header, length = fetch(url, 0, 65536)

    if header[:4] == b"CDF\x01":
        # Classic NetCDF appends fixed-size records. Set the local header copy
        # to zero records so scipy only parses coordinates and field metadata.
        require(int.from_bytes(header[4:8], "big") == TOTAL, "Wrong month count")
        with netcdf_file(io.BytesIO(header[:4] + bytes(4) + header[8:])) as ds:
            verify_metadata(ds.variables, ds._attributes, model, scenario, var, name, False)
            fields = [k for k, v in ds.variables.items() if v.dimensions[0] == "time"]
            v = ds.variables[name]
            require(fields == ["time", name] and v.dimensions == ("time", "lat", "lon")
                    and v.data.dtype == ">f4" and v.shape[1:] == (ROWS, COLS)
                    and ds._recsize == 8 + ROWS * COLS * 4, "Changed NetCDF record layout")
            stride = ds._recsize

        start = length - TOTAL * stride
        # Each record begins with a big-endian Gregorian double, followed by a grid.
        for index in (0, SKIP, TOTAL - 1):
            raw = fetch(url, start + index * stride, 8)[0]
            verify_date(struct.unpack(">d", raw)[0], index)

        offsets = [start + i * stride + 8 for i in range(SKIP, TOTAL)]
        dtype = ">f4"
        shuffled = False
    else:
        with h5py.File(MetadataReader(url, header, length)) as ds:
            verify_metadata(ds, ds.attrs, model, scenario, var, name, True)
            dates = ds["time"][:]
            require(len(dates) == TOTAL, "Wrong HDF5 month count")
            for index, value in enumerate(dates):
                verify_date(value, index)

            v = ds[name]
            require(v.shape == (TOTAL, ROWS, COLS) and v.chunks == (1, ROWS, COLS)
                    and v.dtype.kind == "f" and v.dtype.itemsize == 4
                    and v.id.get_create_plist().get_nfilters() == int(v.shuffle),
                    "Unsupported compressed or reordered HDF5 raster")
            offsets = [v.id.get_chunk_info_by_coord((i, 0, 0)).byte_offset
                       for i in range(SKIP, TOTAL)]
            dtype = v.dtype.str
            shuffled = v.shuffle

    require(len(set(offsets)) == MONTHS and min(offsets) >= 0
            and max(offsets) + ROWS * COLS * 4 <= length, "Invalid month offsets")
    return url, dtype, offsets, shuffled


def read_block(source, start, stop, path):
    url, dtype, offsets, shuffled = source
    rows = []
    for offset in offsets[start:stop]:
        point = ROW * COLS + COL
        width = 2 * COLS + 3
        if shuffled:
            # HDF5 shuffle separates each byte of a float32 into its own plane.
            # Reassemble the nine original values with no rounding or resampling.
            planes = []
            for k in range(4):
                start_byte = offset + k * ROWS * COLS + point
                raw = fetch(url, start_byte, width)[0]
                planes.append(np.ndarray((3, 3), dtype="u1", buffer=raw, strides=(COLS, 1)))
            z = np.stack(planes, axis=-1).view(dtype).reshape(3, 3).astype(float)
        else:
            raw = fetch(url, offset + point * 4, width * 4)[0]
            z = np.ndarray((3, 3), dtype=dtype, buffer=raw, strides=(COLS * 4, 4)).astype(float)

        require(np.isfinite(z).all() and abs(z).max() < 2500, f"Invalid raster in {url}")
        mid = (z[1:, 1:] + z[:-1, 1:] + z[1:, :-1] + z[:-1, :-1]) / 4
        rows.append(mid[::-1].reshape(4))

    tmp = path.with_suffix(".tmp.npy")
    np.save(tmp, rows)
    tmp.replace(path)


def climate(scenario, cache, jobs):
    variables = {}
    for model in MODELS:
        for var in ("tas", "pr"):
            prefix = f"{model}-{var}-{scenario}"
            paths = [cache / f"{prefix}-{i:04d}-{i + BLOCK:04d}.npy"
                     for i in range(0, MONTHS, BLOCK)]
            if not all(path.exists() for path in paths):
                source = locate(model, scenario, var)
                missing = [(source, i * BLOCK, (i + 1) * BLOCK, path)
                           for i, path in enumerate(paths) if not path.exists()]
                with ThreadPoolExecutor(max_workers=jobs) as pool:
                    list(pool.map(lambda task: read_block(*task), missing))

            data = np.concatenate([np.load(p, allow_pickle=False) for p in paths])
            require(data.shape == (MONTHS, 4) and np.isfinite(data).all(),
                    f"Incomplete {prefix}")
            valid = ((-90 < data.min() and data.max() < 60) if var == "tas"
                     else (0 <= data.min() and data.max() < 2000))
            require(valid, f"Implausible monthly data in {prefix}")
            variables[model, var] = data.T
            print(f"Checked {prefix}", flush=True)

    temp = np.stack([variables[m, "tas"] for m in MODELS])
    precip = np.stack([variables[m, "pr"] for m in MODELS]) / 10  # mm to cm
    values = np.stack([np.median(temp, axis=0), temp.std(axis=0, ddof=0),
                       np.median(precip, axis=0), precip.std(axis=0, ddof=0)], axis=-1)
    return values.round(4).tolist()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=Path(".cache/cckp"))
    parser.add_argument("--output", type=Path, default=Path("cckp-climate.json"))
    parser.add_argument("--jobs", type=int, choices=range(1, 25), default=16)
    args = parser.parse_args()

    args.cache.mkdir(exist_ok=True, parents=True)
    result = {ssp: climate(ssp, args.cache, args.jobs) for ssp in SCENARIOS}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, separators=(",", ":"), allow_nan=False))


if __name__ == "__main__":
    main()
