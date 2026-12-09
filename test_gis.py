"""Dataset integrity and Python-to-scene graph contract."""
import hashlib
import unittest
from pathlib import Path

from gis import component_sizes, validate_selection, world_data
from simulation import RoadGraph


class GISTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.graph = RoadGraph()
        cls.world = world_data(cls.graph)

    def test_original_datasets_unchanged(self):
        expected = {
            'ginatilan_roads_clipped.geojson': 'ae71f5748117259b82831e4b79474d4f2fb61ce25682623da0b870653df51ac8',
            'ginatilan_boundary.geojson': 'b300b2888cccb66b0b922afcf28366cc91b316390172f6cc96375fd517dd2908',
        }
        root = Path(__file__).resolve().parent
        for name, checksum in expected.items():
            with self.subTest(name=name):
                self.assertEqual(hashlib.sha256((root / name).read_bytes()).hexdigest(), checksum)

    def test_scene_uses_engine_graph_without_reindexing(self):
        self.assertEqual(self.world['nodes'], self.graph.nodes)
        self.assertEqual(self.world['edges'], self.graph.edges)
        self.assertEqual(len(self.world['nodes']), 5602)
        self.assertEqual(len(self.world['edges']), 5636)

    def test_geographic_extent_and_2d_road_coordinates(self):
        bounds = self.world['metadata']['bounds']
        self.assertTrue(123.30 < bounds['west'] < bounds['east'] < 123.39)
        self.assertTrue(9.54 < bounds['south'] < bounds['north'] < 9.62)
        self.assertTrue(all(len(p) == 2 for p in self.graph.nodes))
        self.assertIn('Mapzen elevation', self.world['metadata']['elevation'])
        self.assertIn('flat ground fallback', self.world['metadata']['elevation'])
        self.assertEqual(sum(self.world['metadata']['road_classes'].values()), 161)
        self.assertEqual(set(self.world['metadata']['road_classes']),
                         {'trunk', 'secondary', 'tertiary', 'residential', 'service', 'unclassified', 'track'})

    def test_connectivity_and_connected_demo(self):
        self.assertEqual([len(c) for c in component_sizes(self.graph)], [5379, 138, 35, 30, 11, 9])
        demo = self.world['demo']
        self.assertGreater(self.graph.shortest(demo['start'], demo['end'])['distance_m'], 150)

    def test_bad_graph_selection_rejected(self):
        for request in (None, [], {}, {'start': -1}, {'start': True},
                        {'start': 0.5}, {'start': len(self.graph.nodes)},
                        {'start': 0, 'blocked': [-1]}, {'start': 0, 'blocked': '0'}):
            with self.subTest(request=request), self.assertRaises(ValueError):
                validate_selection(self.graph, request)


if __name__ == '__main__':
    unittest.main()
