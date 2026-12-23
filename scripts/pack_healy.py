"""Package derived data as local scripts so the demo also works offline."""
import argparse
import json
from pathlib import Path

ASSETS = Path(__file__).resolve().parents[1] / 'assets'
PATHWAYS = ('ssp126', 'ssp245', 'ssp370', 'ssp585')


def read(cache, name):
    return json.loads((cache / (name + '.json')).read_bytes())


def emit(name, variable, obj):
    dest = ASSETS / ('healy-' + name + '.js')
    encoded = json.dumps(obj, separators=(',', ':'), allow_nan=False)
    dest.write_text('// Derived data. See credits.html#sibbork.\nconst '
                    + variable + ' = ' + encoded + ';\n')
    print(f'{dest.name}: {dest.stat().st_size:,} bytes')


def pack(cache):
    soil = read(cache, 'soil')
    climate = read(cache, 'climate')
    stand = read(cache, 'stand')

    assert set(climate) == set(PATHWAYS)
    assert len(soil['ids']) == 201 ** 2
    assert [f['year'] for f in stand['frames']] == list(range(1981, 2021))

    for key in PATHWAYS:
        assert len(climate[key]) == 4 and all(len(cell) == 960 for cell in climate[key])
        run = read(cache, 'stand-' + key)
        assert run['scenario'] == key
        assert [f['year'] for f in run['frames']] == list(range(2021, 2101))
        stand[key] = run['frames']

    emit('soil', 'healySoil', soil)
    emit('climate', 'healyClimate', climate)
    emit('forest', 'healyForest', stand)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('cache', type=Path)
    pack(parser.parse_args().cache)
