"""Small in-memory format checks. No external access or real elevation required."""
import io
import json
import hashlib
import struct
import unittest
from zipfile import ZipFile

from tools.prepare_srtm import ROOT, HGT_SHA256, SIDE, VOID, crop, read_tile


class SrtmTests(unittest.TestCase):
    def test_hgt_corner_registration_and_native_heights(self):
        # A format fixture at the northwest corner tests byte order, negative
        # values and latitude direction without creating a mock geographic asset.
        raster = bytearray(SIDE * 4)
        struct.pack_into('>hh', raster, 0, -10, 30)
        struct.pack_into('>hh', raster, SIDE * 2, 110, 150)
        bounds = dict(west=123, east=123 + 1.1/3600, north=10, south=10 - 1.1/3600)
        self.assertEqual(crop(raster, bounds)['heights'], [-10, 30, 110, 150])
        struct.pack_into('>h', raster, 0, VOID)
        with self.assertRaisesRegex(ValueError, 'Void'):
            crop(raster, bounds)

    def test_native_grid_and_unchanged_model(self):
        assets = ROOT / 'assets/gis'
        data = json.loads((assets / 'srtm.json').read_bytes())
        self.assertEqual(data['hgt_sha256'], HGT_SHA256)
        self.assertEqual(data['granule'], 'G2821149376-LPCLOUD')
        self.assertEqual((data['width'], data['height']), (305, 286))
        self.assertEqual(len(data['heights']), 87230)
        self.assertTrue(all(isinstance(h, int) and -3 <= h <= 881 for h in data['heights']))
        b = data['bounds']
        self.assertAlmostEqual((b['east'] - b['west']) * 3600, 304)
        self.assertAlmostEqual((b['north'] - b['south']) * 3600, 285)
        self.assertEqual(hashlib.sha256((assets / 'terrain.json').read_bytes()).hexdigest(),
                         'aef6b6b45711b744157daf1cdd698520040302992b0064d2e3215d684b269e80')

    def test_no_extrapolation(self):
        with self.assertRaisesRegex(ValueError, 'cover'):
            crop(b'', dict(west=122.99, east=123.1, north=10, south=9.7))

    def test_reject_wrong_tile_and_truncation(self):
        for name in ['N09E122.hgt', 'N09E123.hgt']:
            archive = io.BytesIO()
            with ZipFile(archive, 'w') as z:
                z.writestr(name, b'bad')
            with self.assertRaisesRegex(ValueError, 'N09E123'):
                read_tile(archive)
