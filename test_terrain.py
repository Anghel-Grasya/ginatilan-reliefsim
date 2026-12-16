"""Offline acquisition integrity: real PNG samples, provenance, OSM geometry."""
import hashlib
import json
from pathlib import Path
import struct
import unittest
import zlib

from tools.prepare_gis import decode_png

ROOT = Path(__file__).resolve().parent / 'assets' / 'gis'


class TerrainTests(unittest.TestCase):
    def test_snapshot_checksums(self):
        manifest = json.loads((ROOT / 'checksums.json').read_text())
        self.assertEqual(set(manifest), {
            'barangays.geojson', 'landmarks.json', 'buildings.geojson', 'osm-buildings-source.json',
            'srtm.json', 'terrain.json', 'terrarium-12-3450-1938.png', 'terrarium-12-3451-1938.png',
        })
        for name, expected in manifest.items():
            self.assertEqual(hashlib.sha256((ROOT / name).read_bytes()).hexdigest(), expected)

    def test_png_all_filters_and_fractional_terrarium_heights(self):
        def chunk(kind, payload):
            return struct.pack('>I', len(payload)) + kind + payload + struct.pack('>I', zlib.crc32(kind + payload))
        # One RGB pixel per row; choose residuals that reconstruct the same RGB.
        rows = bytes([0, 128, 5, 128, 1, 128, 5, 128, 2, 0, 0, 0,
                      3, 64, 3, 64, 4, 0, 0, 0])
        png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 5, 8, 2, 0, 0, 0))
               + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))
        self.assertEqual(decode_png(png), [[5.5]] * 5)
        with self.assertRaises(ValueError):
            decode_png(png[:-1] + b'X')

    def test_bundled_terrain_sources_are_intact_and_decodable(self):
        terrain = json.loads((ROOT / 'terrain.json').read_text())
        self.assertEqual(len(terrain['heights']), terrain['width'] * terrain['height'])
        self.assertLess(min(terrain['heights']), 10)
        self.assertGreater(max(terrain['heights']), 800)
        for source in terrain['sources']:
            data = (ROOT / source['file']).read_bytes()
            self.assertEqual(hashlib.sha256(data).hexdigest(), source['sha256'])
            pixels = decode_png(data)
            self.assertEqual((len(pixels), len(pixels[0])), (256, 256))

    def test_imagery_matches_geographic_terrain_bounds(self):
        imagery = json.loads((ROOT / 'imagery.json').read_text(encoding='utf-8'))
        terrain = json.loads((ROOT / 'terrain.json').read_text(encoding='utf-8'))
        image = (ROOT / imagery['file']).read_bytes()
        self.assertEqual(imagery['crs'], 'EPSG:4326')
        self.assertEqual(imagery['bounds'], terrain['bounds'])
        self.assertEqual(hashlib.sha256(image).hexdigest(), imagery['sha256'])
        self.assertEqual(image[:8], b'\x89PNG\r\n\x1a\n')
        self.assertEqual(struct.unpack('>II', image[16:24]), (imagery['width'], imagery['height']))

    def test_buildings_have_original_way_ids_and_closed_geographic_rings(self):
        raw = json.loads((ROOT / 'osm-buildings-source.json').read_text(encoding='utf-8'))
        buildings = json.loads((ROOT / 'buildings.geojson').read_text(encoding='utf-8'))
        ways = {way['id']: way for way in raw['elements']}
        self.assertEqual(len(buildings['features']), 286)
        for feature in buildings['features']:
            ring = feature['geometry']['coordinates'][0]
            self.assertEqual(ring[0], ring[-1])
            self.assertEqual(ring, [[p['lon'], p['lat']] for p in ways[feature['id']]['geometry']])
        self.assertEqual(buildings['metadata']['license'], 'ODbL 1.0')


if __name__ == '__main__':
    unittest.main()
