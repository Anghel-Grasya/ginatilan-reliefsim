"""Terrain-dependent speed and fuel use on the real Ginatilan graph and terrain grid."""
import unittest

import terrain
from simulation import RoadGraph, SPEED, CAPACITY, simulate


class SpeedFactorTests(unittest.TestCase):
    def test_flat_is_neutral_and_uphill_slows_every_vehicle(self):
        for vehicle in SPEED:
            self.assertEqual(terrain.speed_factor(vehicle, 0.0), 1.0)
            factors = [terrain.speed_factor(vehicle, g) for g in (0.0, 0.04, 0.08, 0.12, 0.20)]
            self.assertEqual(factors, sorted(factors, reverse=True))
            self.assertLess(factors[-1], 0.6)

    def test_steep_downhill_is_slower_than_mild_downhill_and_grade_is_clamped(self):
        for vehicle in SPEED:
            self.assertGreater(terrain.speed_factor(vehicle, -0.04), 1.0)
            self.assertLess(terrain.speed_factor(vehicle, -0.20), terrain.speed_factor(vehicle, -0.04))
            self.assertEqual(terrain.speed_factor(vehicle, 0.9), terrain.speed_factor(vehicle, terrain.MAX_GRADE))

    def test_trucks_lose_more_speed_on_a_climb_than_motorcycles(self):
        self.assertLess(terrain.speed_factor('truck', 0.08), terrain.speed_factor('motorcycle', 0.08))


class FuelFactorTests(unittest.TestCase):
    def test_uphill_costs_more_and_downhill_saves_but_is_floored(self):
        for vehicle in SPEED:
            self.assertEqual(terrain.fuel_grade_factor(vehicle, 0.0), 1.0)
            self.assertGreater(terrain.fuel_grade_factor(vehicle, 0.1), 1.0)
            self.assertLess(terrain.fuel_grade_factor(vehicle, -0.05), 1.0)
            self.assertEqual(terrain.fuel_grade_factor(vehicle, -0.2), terrain.DOWNHILL_FUEL_FLOOR)

    def test_load_scales_fuel_between_empty_and_full(self):
        self.assertEqual(terrain.load_fraction_factor('truck', 100, 100), 1.0)
        self.assertEqual(terrain.load_fraction_factor('truck', 0, 100), terrain.EMPTY_FUEL_RATIO['truck'])
        self.assertAlmostEqual(terrain.load_fraction_factor('truck', 50, 100),
                               (1.0 + terrain.EMPTY_FUEL_RATIO['truck']) / 2)

    def test_flat_trip_fuel_is_rate_times_distance_with_empty_return(self):
        leg = terrain.flat_leg(10000, 25)
        expected = 0.28 * 10 * (1.0 + terrain.EMPTY_FUEL_RATIO['truck'])
        self.assertAlmostEqual(terrain.trip_fuel_l('truck', 100, 100, leg), expected)
        breakdown = terrain.trip_fuel_breakdown_l('truck', 100, 100, leg)
        self.assertGreater(breakdown['outbound_l'], 0)
        self.assertGreater(breakdown['return_l'], 0)
        self.assertAlmostEqual(breakdown['outbound_l'] + breakdown['return_l'], expected)


class TerrainEngineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.graph = RoadGraph()

    def run_scenario(self, **overrides):
        return simulate(self.graph, {
            'scenario_id': 'terrain-test', 'start': 3215,
            'destinations': [{'id': 'receiver', 'node': 2924, 'demand': 100}],
            'vehicle': 'truck', 'fleet': 1, 'stock': 100, 'include_playback': True,
            'blocked': [4654], **overrides,
        })

    def test_terrain_grid_loads_and_covers_every_graph_node(self):
        self.assertIsNotNone(self.graph.terrain)
        heights = self.graph.node_elevations()
        self.assertEqual(len(heights), len(self.graph.nodes))
        self.assertTrue(all(h is not None for h in heights))

    def test_flat_mode_keeps_the_legacy_constant_speed_travel_time(self):
        result = self.run_scenario(terrain_model=False)
        self.assertEqual(result['terrain_model']['enabled'], False)
        profile = result['route_profiles']['receiver']
        flat = result['destinations'][0]['distance_m'] / 1000 / SPEED['truck'] * 60
        self.assertAlmostEqual(profile['out_min'], flat, places=2)
        self.assertEqual(profile['out_min'], profile['return_min'])
        self.assertNotIn('outbound_cumulative_min', result['playback']['routes']['receiver'])

    def test_terrain_slows_the_climb_and_the_return_is_faster_than_the_outbound(self):
        flat = self.run_scenario(terrain_model=False)
        hilly = self.run_scenario()
        profile = hilly['route_profiles']['receiver']
        self.assertTrue(hilly['terrain_model']['enabled'])
        self.assertGreater(profile['out_min'], flat['route_profiles']['receiver']['out_min'])
        self.assertLess(profile['return_min'], profile['out_min'])
        self.assertLessEqual(profile['max_grade_pct'], terrain.MAX_GRADE * 100)
        self.assertGreater(hilly['delivery_completed_min'], flat['delivery_completed_min'])

    def test_fuel_is_reported_per_trip_per_vehicle_and_in_total(self):
        result = self.run_scenario(fleet=2, stock=250,
                                   destinations=[{'id': 'receiver', 'node': 2924, 'demand': 230}])
        returns = [e for e in result['playback']['events'] if e['type'] == 'RETURN_ARRIVE']
        self.assertEqual(len(returns), result['trips'])
        self.assertTrue(all(e['fuel_l'] > 0 for e in returns))
        self.assertAlmostEqual(sum(e['fuel_l'] for e in returns), result['fuel_used_l'], delta=0.02)
        self.assertAlmostEqual(sum(result['fuel_by_vehicle_l']), result['fuel_used_l'], delta=0.02)
        self.assertEqual(len(result['fuel_by_vehicle_l']), 2)

    def test_missing_terrain_grid_falls_back_to_flat_speed(self):
        graph = RoadGraph()
        graph.terrain = None
        graph._elevations = None
        result = simulate(graph, {'scenario_id': 'fallback', 'start': 3215,
                                  'destinations': [{'node': 2924, 'demand': 100}], 'stock': 100, 'fleet': 1})
        self.assertFalse(result['terrain_model']['enabled'])
        self.assertIn('unavailable', result['terrain_model']['reason'])
        self.assertGreater(result['fuel_used_l'], 0)


if __name__ == '__main__':
    unittest.main()
