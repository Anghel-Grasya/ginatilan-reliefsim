"""Terrain-dependent speed and fuel use on the real Ginatilan graph and terrain grid."""
import unittest

import terrain
from simulation import RoadGraph, SPEED, CAPACITY, VEHICLES, simulate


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

    def test_each_vehicle_has_its_own_terrain_and_load_profile(self):
        vehicles = ('elf_van', 'l300', 'elf_dropside', 'six_wheeler', 'hilux', 'innova', 'vios')
        self.assertEqual(len({terrain.TERRAIN_SENSITIVITY[v] for v in vehicles}), len(vehicles))
        for vehicle in vehicles:
            with self.subTest(vehicle=vehicle):
                capacity_kg = CAPACITY[vehicle] * 10
                self.assertLess(terrain.load_speed_factor(vehicle, capacity_kg, capacity_kg), 1.0)
                self.assertLess(terrain.speed_factor(vehicle, 0.08), 1.0)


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

    def test_flat_uphill_and_downhill_segments_change_trip_speed_and_fuel(self):
        class StraightGraph:
            nodes = [(0, 0), (0, 0.01)]
            edges = [(0, 1, 1000.0, 'secondary')]
            adj = [[0], [0]]

            def __init__(self, elevations):
                self.elevations = elevations

            def node_elevations(self):
                return self.elevations

        model = terrain.TerrainModel({
            'bounds': {'west': 0, 'east': 1, 'south': 0, 'north': 1},
            'width': 2, 'height': 2, 'heights': [0, 0, 0, 0],
        })
        flat = model.leg(StraightGraph([0, 0]), [0, 1], 'elf_van', 40, 0, 1400)
        uphill = model.leg(StraightGraph([0, 5]), [0, 1], 'elf_van', 40, 0, 1400)
        downhill = model.leg(StraightGraph([5, 0]), [0, 1], 'elf_van', 40, 0, 1400)
        self.assertAlmostEqual(flat['out_min'], flat['return_min'])
        self.assertGreater(uphill['out_min'], flat['out_min'])
        self.assertLess(downhill['out_min'], flat['out_min'])
        self.assertGreater(uphill['fuel_km_out'], flat['fuel_km_out'])
        self.assertLess(downhill['fuel_km_out'], flat['fuel_km_out'])

    def test_terrain_grid_loads_and_covers_every_graph_node(self):
        self.assertIsNotNone(self.graph.terrain)
        heights = self.graph.node_elevations()
        self.assertEqual(len(heights), len(self.graph.nodes))
        self.assertTrue(all(h is not None for h in heights))

    def test_flat_mode_removes_grade_effect_but_keeps_load_effect(self):
        result = self.run_scenario(terrain_model=False)
        self.assertEqual(result['terrain_model']['enabled'], False)
        profile = result['route_profiles']['receiver']
        trip = result['trip_metrics'][0]
        distance_km = result['destinations'][0]['distance_m'] / 1000
        self.assertAlmostEqual(profile['out_min'],
                               distance_km / trip['outbound_average_speed_kph'] * 60, places=2)
        self.assertAlmostEqual(profile['return_min'], distance_km / SPEED['truck'] * 60, places=2)
        self.assertGreater(profile['out_min'], profile['return_min'])
        route = self.graph.shortest(3215, 2924, {4654}, vehicle='truck', terrain_model=False)
        self.assertEqual(result['destinations'][0]['fuel_l'], route['fuel_l'])
        self.assertNotIn('outbound_cumulative_min', result['playback']['routes']['receiver'])

    def test_actual_payload_mass_slows_and_increases_outbound_fuel_for_each_vehicle(self):
        for vehicle, profile in VEHICLES.items():
            if vehicle not in ('elf_van', 'l300', 'elf_dropside', 'six_wheeler', 'hilux', 'innova', 'vios'):
                continue
            capacity = profile['capacity']

            def trip(packs):
                return simulate(self.graph, {
                    'scenario_id': f'payload-{vehicle}', 'start': 3215,
                    'destinations': [{'id': 'receiver', 'node': 2924, 'demand': packs}],
                    'vehicle': vehicle, 'fleet': 1, 'stock': packs,
                    'pack_weight_kg': 12.5, 'terrain_model': False, 'include_playback': True,
                })

            half = trip(capacity // 2)['trip_metrics'][0]
            full = trip(capacity)['trip_metrics'][0]
            with self.subTest(vehicle=vehicle):
                self.assertEqual(full['cargo_weight_kg'], capacity * 12.5)
                self.assertLess(full['outbound_average_speed_kph'], half['outbound_average_speed_kph'])
                self.assertGreater(full['outbound_fuel_l'], half['outbound_fuel_l'])
                self.assertEqual(full['return_travel_min'], half['return_travel_min'])
                self.assertEqual(full['return_fuel_l'], half['return_fuel_l'])

    def test_capacity_is_enforced_by_multiple_rated_load_dispatches(self):
        result = simulate(self.graph, {
            'scenario_id': 'capacity-test', 'start': 3215,
            'destinations': [{'id': 'receiver', 'node': 2924, 'demand': 300}],
            'vehicle': 'elf_van', 'fleet': 1, 'stock': 300,
            'pack_weight_kg': 12.5, 'terrain_model': False,
        })
        self.assertEqual(result['delivered'], 300)
        self.assertEqual(len(result['trip_metrics']), 3)
        self.assertTrue(all(trip['packs'] <= 140 for trip in result['trip_metrics']))
        self.assertTrue(all(trip['cargo_weight_kg'] <= trip['capacity_kg'] for trip in result['trip_metrics']))

    def test_same_vehicle_and_route_calculates_each_cargo_load_independently(self):
        def trip(packs):
            return self.run_scenario(
                stock=packs, destinations=[{'id': 'receiver', 'node': 2924, 'demand': packs}],
                pack_weight_kg=10, terrain_model=False,
            )['trip_metrics'][0]

        light, heavy = trip(10), trip(50)
        self.assertEqual(light['distance_m'], heavy['distance_m'])
        self.assertEqual((light['cargo_weight_kg'], heavy['cargo_weight_kg']), (100, 500))
        self.assertLess(heavy['outbound_average_speed_kph'], light['outbound_average_speed_kph'])
        self.assertGreater(heavy['outbound_fuel_l'], light['outbound_fuel_l'])
        self.assertEqual(heavy['return_average_speed_kph'], light['return_average_speed_kph'])
        self.assertEqual(heavy['return_fuel_l'], light['return_fuel_l'])

    def test_different_vehicles_calculate_different_metrics_for_the_same_cargo(self):
        results = {}
        for vehicle in ('elf_van', 'hilux'):
            results[vehicle] = simulate(self.graph, {
                'scenario_id': 'same-cargo-different-vehicle', 'start': 3215,
                'destinations': [{'id': 'receiver', 'node': 2924, 'demand': 30}],
                'vehicle': vehicle, 'fleet': 1, 'stock': 30,
                'pack_weight_kg': 10, 'terrain_model': False,
            })['trip_metrics'][0]
        self.assertEqual(results['elf_van']['cargo_weight_kg'], results['hilux']['cargo_weight_kg'])
        self.assertNotEqual(results['elf_van']['vehicle_label'], results['hilux']['vehicle_label'])
        self.assertNotEqual(results['elf_van']['outbound_average_speed_kph'],
                            results['hilux']['outbound_average_speed_kph'])
        self.assertNotEqual(results['elf_van']['outbound_fuel_l'], results['hilux']['outbound_fuel_l'])

    def test_alternative_routes_use_their_own_distance_and_elevation_metrics(self):
        open_route = self.run_scenario(blocked=[])['trip_metrics'][0]
        detour = self.run_scenario(blocked=[4654])['trip_metrics'][0]
        self.assertNotEqual(open_route['distance_m'], detour['distance_m'])
        self.assertNotEqual(open_route['ascent_m'], detour['ascent_m'])
        self.assertNotEqual(open_route['outbound_average_speed_kph'],
                            detour['outbound_average_speed_kph'])
        self.assertNotEqual(open_route['outbound_fuel_l'], detour['outbound_fuel_l'])

    def test_payload_limit_splits_same_receiver_into_distinct_trip_metrics(self):
        result = self.run_scenario(
            stock=80, destinations=[{'id': 'receiver', 'node': 2924, 'demand': 80}],
            pack_weight_kg=10, max_payload_kg=500, terrain_model=False,
        )
        trips = result['trip_metrics']
        self.assertEqual([trip['packs'] for trip in trips], [50, 30])
        self.assertTrue(all(trip['cargo_weight_kg'] <= trip['max_payload_kg'] for trip in trips))
        self.assertEqual(trips[0]['payload_utilization_pct'], 100.0)
        self.assertEqual(trips[1]['payload_utilization_pct'], 60.0)
        self.assertNotEqual(trips[0]['outbound_average_speed_kph'],
                            trips[1]['outbound_average_speed_kph'])
        self.assertGreater(trips[0]['outbound_fuel_l'], trips[1]['outbound_fuel_l'])
        self.assertEqual(trips[0]['return_average_speed_kph'], trips[1]['return_average_speed_kph'])
        self.assertEqual(trips[0]['return_fuel_l'], trips[1]['return_fuel_l'])
        self.assertIn('split across trips', result['destinations'][0]['dispatch_note'])

    def test_payload_limits_are_configurable_and_cannot_be_exceeded_by_one_pack(self):
        result = self.run_scenario(
            stock=20, destinations=[{'id': 'receiver', 'node': 2924, 'demand': 20}],
            pack_weight_kg=10, max_payload_kg=100, terrain_model=False,
        )
        self.assertEqual(result['vehicle_profile']['max_payload_kg'], 100)
        self.assertTrue(all(trip['cargo_weight_kg'] <= 100 for trip in result['trip_metrics']))
        with self.assertRaisesRegex(ValueError, 'cannot carry one relief pack'):
            self.run_scenario(pack_weight_kg=10, max_payload_kg=9)

    def test_illustrative_payload_limits_match_the_configured_vehicle_profiles(self):
        expected = {
            'l300': 1200, 'elf_van': 2000, 'elf_dropside': 2000,
            'six_wheeler': 5000, 'hilux': 1000, 'innova': 500, 'vios': 350,
        }
        self.assertEqual({key: VEHICLES[key]['max_payload_kg'] for key in expected}, expected)

    def test_total_fuel_is_outbound_plus_empty_return_and_playback_uses_trip_metrics(self):
        result = simulate(self.graph, {
            'scenario_id': 'trip-metric-parity', 'start': 3215,
            'destinations': [{'id': 'receiver', 'node': 2924, 'demand': 70}],
            'vehicle': 'elf_van', 'fleet': 1, 'stock': 70,
            'pack_weight_kg': 10, 'terrain_model': True, 'include_playback': True,
        })
        trip = result['trip_metrics'][0]
        events = result['playback']['events']
        depart = next(event for event in events if event['type'] == 'DEPART')
        returning = next(event for event in events if event['type'] == 'RETURN_DEPART')
        arrival = next(event for event in events if event['type'] == 'ARRIVE')
        return_arrival = next(event for event in events if event['type'] == 'RETURN_ARRIVE')
        self.assertEqual(depart['cargo_weight_kg'], trip['cargo_weight_kg'])
        self.assertEqual(returning['cargo_weight_kg'], 0)
        self.assertAlmostEqual(arrival['minute'] - depart['minute'], trip['outbound_travel_min'], places=2)
        self.assertAlmostEqual(return_arrival['minute'] - returning['minute'], trip['return_travel_min'], places=2)
        self.assertEqual(result['fuel_consumed_l'], result['outbound_fuel_l'] + result['return_fuel_l'])
        self.assertEqual(trip['total_fuel_l'], trip['outbound_fuel_l'] + trip['return_fuel_l'])

    def test_pack_weight_is_validated(self):
        for weight in (0, 100.1, True, float('nan')):
            with self.subTest(weight=weight), self.assertRaises(ValueError):
                self.run_scenario(pack_weight_kg=weight)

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
