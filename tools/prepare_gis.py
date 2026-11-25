"""One-time, bounded public data acquisition. Standard library; no keys or billing.

Run from any directory with Python 3.11+. Runtime never contacts these services.
"""
import hashlib
import json
import math
from pathlib import Path
import struct
import urllib.parse
import urllib.request
import zlib

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets' / 'gis'
ZOOM = 12


def download(url, body=None):
    request = urllib.request.Request(url, data=body, headers={
        'User-Agent': 'GinatilanReliefSim/academic-poc (bounded offline GIS extract)',
    })
    with urllib.request.urlopen(request, timeout=100) as response:
        return response.read()


def decode_png(data):
    """Decode non-interlaced 8-bit RGB/RGBA Terrarium PNG, including all filters."""
    if data[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('Not PNG')
    pos, compressed = 8, bytearray()
    while pos < len(data):
        size = struct.unpack('>I', data[pos:pos + 4])[0]
        kind, chunk = data[pos + 4:pos + 8], data[pos + 8:pos + 8 + size]
        if zlib.crc32(kind + chunk) != struct.unpack('>I', data[pos + 8 + size:pos + 12 + size])[0]:
            raise ValueError('PNG checksum mismatch')
        if kind == b'IHDR':
            width, height, depth, color, compression, filtering, interlace = struct.unpack('>IIBBBBB', chunk)
            if depth != 8 or color not in (2, 6) or compression or filtering or interlace:
                raise ValueError('Unsupported PNG format')
            channels = 3 if color == 2 else 4
        if kind == b'IDAT':
            compressed.extend(chunk)
        pos += size + 12
    raw = zlib.decompress(compressed)
    stride = width * channels
    if len(raw) != (stride + 1) * height:
        raise ValueError('Invalid PNG length')
    previous = bytearray(stride)
    rows = []
    for y in range(height):
        offset = y * (stride + 1)
        filter_type = raw[offset]
        row = bytearray(raw[offset + 1:offset + 1 + stride])
        for i in range(stride):
            a = row[i - channels] if i >= channels else 0
            b = previous[i]
            c = previous[i - channels] if i >= channels else 0
            p = a + b - c
            distances = [abs(p - a), abs(p - b), abs(p - c)]
            paeth = [a, b, c][distances.index(min(distances))]
            if filter_type > 4:
                raise ValueError('Invalid PNG filter')
            row[i] = (row[i] + [0, a, b, (a + b) // 2, paeth][filter_type]) % 256
        rows.append([row[i] * 256 + row[i + 1] + row[i + 2] / 256 - 32768
                     for i in range(0, stride, channels)])
        previous = row
    return rows


def tile_pixel(lon, lat):
    scale = 2 ** ZOOM * 256
    return ((lon + 180) / 360 * scale,
            (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * scale)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    # Includes entire supplied municipal boundary plus context, not merely roads.
    boundary = json.loads((ROOT / 'ginatilan_boundary.geojson').read_text())
    def points(value):
        if isinstance(value[0], (float, int)):
            yield value
        else:
            for item in value:
                yield from points(item)
    coords = list(points(boundary['features'][0]['geometry']['coordinates']))
    west, east = min(p[0] for p in coords) - .003, max(p[0] for p in coords) + .003
    south, north = min(p[1] for p in coords) - .003, max(p[1] for p in coords) + .003
    tiles, sources = {}, []
    nw, se = tile_pixel(west, north), tile_pixel(east, south)
    for x in range(int(nw[0] // 256), int(se[0] // 256) + 1):
        for y in range(int(nw[1] // 256), int(se[1] // 256) + 1):
            url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{ZOOM}/{x}/{y}.png'
            path = OUT / f'terrarium-{ZOOM}-{x}-{y}.png'
            if not path.exists():
                path.write_bytes(download(url))
            data = path.read_bytes()
            tiles[x, y] = decode_png(data)
            sources.append({'url': url, 'file': path.name, 'sha256': hashlib.sha256(data).hexdigest()})
    def sample(lon, lat):
        px, py = tile_pixel(lon, lat)
        # Pixel center convention; bounded area is away from outer tile edges.
        px, py = px - .5, py - .5
        ix, iy = math.floor(px), math.floor(py)
        def value(x, y):
            return tiles[x // 256, y // 256][y % 256][x % 256]
        fx, fy = px - ix, py - iy
        return round((value(ix, iy) * (1 - fx) + value(ix + 1, iy) * fx) * (1 - fy)
                     + (value(ix, iy + 1) * (1 - fx) + value(ix + 1, iy + 1) * fx) * fy, 2)
    size = 161
    heights = [sample(west + (east - west) * x / (size - 1), north - (north - south) * y / (size - 1))
               for y in range(size) for x in range(size)]
    terrain = {'bounds': {'west': west, 'east': east, 'south': south, 'north': north},
               'width': size, 'height': size, 'heights': heights, 'units': 'metres',
               'vertical_reference': 'Source terrain height; local vertical datum not independently verified',
               'source_zoom': ZOOM, 'sources': sources,
               'attribution': 'Mapzen terrain; SRTM/GMTED2010 courtesy USGS; ETOPO1 NOAA',
               'access_date': '2026-11-25'}
    (OUT / 'terrain.json').write_text(json.dumps(terrain, separators=(',', ':')), encoding='utf-8')
    query = f'[out:json][timeout:90];way["building"]({south},{west},{north},{east});out body geom;'
    endpoint = 'https://overpass-api.de/api/interpreter'
    raw_path = OUT / 'osm-buildings-source.json'
    if not raw_path.exists():
        raw_path.write_bytes(download(endpoint + '?' + urllib.parse.urlencode({'data': query})))
    source = json.loads(raw_path.read_text(encoding='utf-8'))
    if source.get('remark'):
        raise ValueError(f'Incomplete Overpass result: {source["remark"]}')
    features = []
    for way in source['elements']:
        ring = [[p['lon'], p['lat']] for p in way.get('geometry', [])]
        if len(ring) < 4 or ring[0] != ring[-1]:
            continue
        features.append({'type': 'Feature', 'id': way['id'],
                         'properties': way.get('tags', {}),
                         'geometry': {'type': 'Polygon', 'coordinates': [ring]}})
    buildings = {'type': 'FeatureCollection', 'features': features,
                 'metadata': {'query': query, 'endpoint': 'https://overpass-api.de/api/interpreter',
                              'osm_base': source.get('osm3s', {}).get('timestamp_osm_base'),
                              'access_date': '2026-11-25', 'license': 'ODbL 1.0',
                              'attribution': '© OpenStreetMap contributors',
                              'scope': 'Closed building ways in bounding box; relations omitted; completeness unverified'}}
    (OUT / 'buildings.geojson').write_text(json.dumps(buildings, separators=(',', ':')), encoding='utf-8')
    manifest = {path.name: hashlib.sha256(path.read_bytes()).hexdigest()
                for path in sorted(OUT.iterdir()) if path.suffix in ('.png', '.json', '.geojson')
                and path.name != 'checksums.json'}
    (OUT / 'checksums.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'bounds': terrain['bounds'], 'tiles': len(tiles), 'samples': len(heights),
                      'height_range_m': [min(heights), max(heights)], 'buildings': len(features)}, indent=2))


if __name__ == '__main__':
    main()
