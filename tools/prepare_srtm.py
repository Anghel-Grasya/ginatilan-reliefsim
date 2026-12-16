"""Reproduce the Live 3D SRTMGL1 elevation grid.

Pass the original Earthdata HGT or ZIP as the first argument and an empty output
directory as the second. Never overwrite the terrain used by Python.
"""
import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
import struct
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
GRANULE = 'N09E123.SRTMGL1.hgt'
URL = ('https://data.lpdaac.earthdatacloud.nasa.gov/lp-prod-protected/'
       f'SRTMGL1.003/{GRANULE}/{GRANULE}.zip')
INTERVALS = 3600
SIDE = INTERVALS + 1
VOID = -32768
HGT_SHA256 = '20f29310d8490eab31da3c76e707a22dc5540ba981a4208b72ed6a02feeb60c2'


def read_tile(archive):
    if isinstance(archive, Path) and archive.suffix.lower() == '.hgt':
        if archive.name != 'N09E123.hgt' or archive.stat().st_size != 2 * SIDE * SIDE:
            raise ValueError('Expected a 3601 x 3601 N09E123 HGT raster')
        return archive.read_bytes()
    with ZipFile(archive) as z:
        files = [f for f in z.infolist() if f.filename in ('N09E123.hgt', GRANULE)]
        if len(files) != 1 or files[0].file_size != 2 * SIDE * SIDE:
            raise ValueError('Expected one 3601 x 3601 N09E123 HGT raster')
        # Reading the single named member to EOF checks its CRC without extracting paths.
        return z.read(files[0])


def crop(tile, bounds):
    west, east, south, north = (bounds[k] for k in ('west', 'east', 'south', 'north'))
    if not (123 <= west < east <= 124 and 9 <= south < north <= 10):
        raise ValueError('N09E123 does not cover the requested bounds')
    # HGT posts include both degree endpoints. Row 0 is at 10 N, column 0 at 123 E.
    left, right = math.ceil((west - 123) * INTERVALS), math.floor((east - 123) * INTERVALS)
    top, bottom = math.ceil((10 - north) * INTERVALS), math.floor((10 - south) * INTERVALS)
    if left >= right or top >= bottom:
        raise ValueError('Too few SRTM posts for a grid')
    # Take only original posts inside the satellite image. The existing margin
    # is 0.003 degrees, so trimming less than one post still covers all sites.
    width = right - left + 1
    scan = struct.Struct(f'>{width}h')
    heights = []
    for row in range(top, bottom + 1):
        values = scan.unpack_from(tile, 2 * (row * SIDE + left))
        if VOID in values:
            raise ValueError(f'Void at HGT row {row}, column {left + values.index(VOID)}')
        heights.extend(values)
    extent = dict(west=123 + left / INTERVALS, east=123 + right / INTERVALS,
                  north=10 - top / INTERVALS, south=10 - bottom / INTERVALS)
    return dict(width=width, height=bottom - top + 1, bounds=extent, heights=heights)


def prepare(archive, out):
    tile = read_tile(archive)
    if sha256(tile).hexdigest() != HGT_SHA256:
        raise ValueError('HGT differs from the reviewed Earthdata input')
    imagery = json.loads((ROOT / 'assets/gis/imagery.json').read_bytes())
    if imagery['crs'] != 'EPSG:4326':
        raise ValueError('Unexpected imagery coordinate system')
    grid = crop(tile, imagery['bounds'])
    grid.update(units='metres', crs='EPSG:4326', vertical_reference='EGM96 geoid',
                source='NASA LP DAAC SRTMGL1.003', doi='10.5067/MEASURES/SRTM/SRTMGL1.003',
                granule='G2821149376-LPCLOUD', url=URL,
                hgt_sha256=sha256(tile).hexdigest(),
                processing='Native one-arc-second posts inside Sentinel-2 bounds, north to south')
    out.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(grid, separators=(',', ':'), allow_nan=False).encode()
    with (out / 'srtm.json').open('xb') as stream:
        stream.write(payload)
    print(json.dumps(dict(input_bytes=archive.stat().st_size, hgt_bytes=len(tile),
                          processed_bytes=len(payload), sha256=sha256(payload).hexdigest(),
                          width=grid['width'], height=grid['height'],
                          minimum=min(grid['heights']), maximum=max(grid['heights']))))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('out', type=Path)
    args = parser.parse_args()
    prepare(args.archive, args.out)
