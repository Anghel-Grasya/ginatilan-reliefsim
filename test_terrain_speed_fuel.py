import unittest
from types import SimpleNamespace
from unittest.mock import patch

from simulation import RoadGraph, simulate
from terrain import TerrainGrid, fuel_litres, load_terrain


class TerrainSpeedFuelTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.graph = RoadGraph()

    def request(self, **overrides):
        request = dict(scenario_id='terrain-test', start=3215, fleet=1, vehicle='truck',
                       stock=100, include_playback=True,
                       destinations=[{'id': 'open', 'node': 2924, 'demand': 100},
                                     {'id': 'isolated', 'node': 6, 'demand': 45}])
        request.update(overrides)
        return request

    def test_matches_flat_routes_and_deliveries_with_different_event_minutes(self):
        request = self.request()
        flat = simulate(self.graph, request)
        self.assertEqual(flat, simulate(self.graph, {**request, 'terrain_model': False}))
        self.assertNotIn('travel', flat)
        terrain = simulate(self.graph, {**request, 'terrain_model': True})
        self.assertEqual((terrain['delivered'], terrain['unmet'], terrain['trips']), (100, 45, 1))
        self.assertEqual(terrain['destinations'][1], flat['destinations'][1])
        route = terrain['playback']['routes']['open']
        self.assertEqual({key: route[key] for key in flat['playback']['routes']['open']},
                         flat['playback']['routes']['open'])
        site = terrain['destinations'][0]
        self.assertGreater(site['outbound_travel_min'], flat['makespan_min'] - 4)
        self.assertNotAlmostEqual(site['outbound_travel_min'], site['return_travel_min'])
        event = {item['type']: item['minute'] for item in terrain['playback']['events']}
        for field, begin, end in [('outbound_cumulative_min', 'DEPART', 'ARRIVE'),
                                  ('return_cumulative_min', 'RETURN_DEPART', 'RETURN_ARRIVE')]:
            self.assertEqual(len(route[field]), len(route['nodes']))
            self.assertAlmostEqual(route[field][-1], event[end] - event[begin])
            self.assertTrue(all(a < b for a, b in zip(route[field], route[field][1:])))
        travel = terrain['travel']
        self.assertAlmostEqual(travel['distance_km'], route['distance_m'] / 500, places=4)
        self.assertAlmostEqual(travel['driving_min'], site['outbound_travel_min'] + site['return_travel_min'])
        self.assertAlmostEqual(travel['average_speed_kph'], 60 * travel['distance_km'] / travel['driving_min'])
        self.assertAlmostEqual(travel['fuel_l'], travel['outbound_fuel_l'] + travel['return_fuel_l'])
        partial = simulate(self.graph, {**request, 'stock': 50, 'terrain_model': True})['travel']
        self.assertLess(partial['outbound_fuel_l'], travel['outbound_fuel_l'])
        self.assertEqual(partial['return_fuel_l'], travel['return_fuel_l'])
        self.assertLess(partial['driving_min'], travel['driving_min'])

    def test_hand_calculation_for_one_kilometre_and_a_four_percent_grade(self):
        grid = TerrainGrid({'bounds': {'west': 0, 'east': 1, 'south': 0, 'north': 1},
                            'width': 2, 'height': 2, 'heights': [0, 40, 0, 40]}, 'synthetic')
        graph = SimpleNamespace(nodes=[(0, .5), (1, .5)],
                                edges=[(0, 1, 1000, 'residential'), (0, 1, 1000, 'primary')])
        route = {'nodes': [0, 1], 'edges': [0]}
        truck = grid.profile(graph, route, 'truck', 25)
        car = grid.profile(graph, route, 'car', 35)
        primary = grid.profile(graph, {**route, 'edges': [1]}, 'truck', 25)
        self.assertAlmostEqual(truck['outbound_cumulative_min'][-1], 60 / (25 * .86 * .80))
        self.assertAlmostEqual(truck['return_cumulative_min'][-1], 60 / (25 * .86 * 1.05))
        self.assertAlmostEqual(car['outbound_cumulative_min'][-1], 60 / (35 * .86 * .90))
        self.assertLess(primary['outbound_cumulative_min'][-1], truck['outbound_cumulative_min'][-1])
        half, empty_return = fuel_litres('truck', 100, 50, truck)
        full, full_return = fuel_litres('truck', 100, 100, truck)
        empty, _ = fuel_litres('truck', 100, 0, truck)
        self.assertAlmostEqual(half, .28 * 1.08 * 1.28 * .85)
        self.assertAlmostEqual(empty_return, .28 * 1.08 * .90 * .70)
        self.assertLess(empty, half)
        self.assertLess(half, full)
        self.assertEqual(empty_return, full_return)

    def test_custom_terrain_hand_calculation_uses_rated_kg_and_selected_fuel_rate(self):
        grid = TerrainGrid({'bounds': {'west': 0, 'east': 1, 'south': 0, 'north': 1},
                            'width': 2, 'height': 2, 'heights': [0, 40, 0, 40]}, 'synthetic')
        graph = SimpleNamespace(nodes=[(0, .5), (1, .5)], edges=[(0, 1, 1000, 'residential')])
        route = grid.profile(graph, {'nodes': [0, 1], 'edges': [0]}, 'custom_truck', 32,
                             packs=82, capacity=82, pack_kg=12.5, payload_kg=1030)
        load = 1025 / 1030
        self.assertEqual(route['cargo_kg'], 1025)
        self.assertAlmostEqual(route['load_fraction'], load)
        self.assertAlmostEqual(route['outbound_cumulative_min'][-1], 60 / (32 * .86 * .80 * (1 - .18 * load)))
        self.assertAlmostEqual(route['return_cumulative_min'][-1], 60 / (32 * .86 * 1.05))
        out, back = fuel_litres('custom_truck', 82, 82, route, 12.5, fuel_rate=18, payload_kg=1030)
        self.assertAlmostEqual(out, .18 * 1.08 * 1.28 * (.70 + .30 * load))
        self.assertAlmostEqual(back, .18 * 1.08 * .90 * .70)

    def test_custom_terrain_uses_pack_mass_even_when_capacity_is_unchanged(self):
        request = self.request(vehicle='custom_car', terrain_model=True, stock=10,
                               vehicle_profile={'category': 'car', 'label': 'Custom Car',
                                                'payload_kg': 105, 'base_speed_kph': 38,
                                                'fuel_l_per_100km': 12})
        light = simulate(self.graph, {**request, 'pack_kg': 10})
        heavy = simulate(self.graph, {**request, 'pack_kg': 10.5})
        self.assertEqual((light['delivered'], heavy['delivered']), (10, 10))
        self.assertEqual([run['vehicles'][0]['capacity_packs'] for run in (light, heavy)], [10, 10])
        self.assertEqual([run['trip_stats'][0]['cargo_kg'] for run in (light, heavy)], [100, 105])
        self.assertGreater(heavy['travel']['driving_min'], light['travel']['driving_min'])
        self.assertGreater(heavy['travel']['outbound_fuel_l'], light['travel']['outbound_fuel_l'])
        self.assertEqual(heavy['travel']['return_fuel_l'], light['travel']['return_fuel_l'])

    def test_pack_mass_changes_payload_speed_time_and_fuel(self):
        request = self.request()
        light = simulate(self.graph, {**request, 'pack_kg': 5, 'terrain_model': True})
        heavy = simulate(self.graph, {**request, 'pack_kg': 20, 'terrain_model': True})
        self.assertEqual(light['travel']['distance_km'], heavy['travel']['distance_km'])
        self.assertGreater(light['travel']['average_speed_kph'],
                           heavy['travel']['average_speed_kph'])
        self.assertLess(light['travel']['driving_min'], heavy['travel']['driving_min'])
        self.assertLess(light['travel']['outbound_fuel_l'],
                        heavy['travel']['outbound_fuel_l'])
        self.assertEqual(light['travel']['return_fuel_l'],
                         heavy['travel']['return_fuel_l'])
        self.assertEqual(light['trip_stats'][0]['cargo_kg'], 500)
        self.assertEqual(heavy['trip_stats'][0]['cargo_kg'], 2000)

    def test_terrain_mode_works_for_truck_l300_and_motorcycle(self):
        for vehicle, capacity in [('truck', 100), ('l300', 60), ('motorcycle', 10)]:
            with self.subTest(vehicle=vehicle):
                request = self.request(vehicle=vehicle, stock=capacity,
                                       destinations=[{'id': 'open', 'node': 2924,
                                                      'demand': capacity}],
                                       terrain_model=True)
                result = simulate(self.graph, request)
                self.assertEqual(result['delivered'], capacity)
                self.assertGreater(result['travel']['driving_min'], 0)
                self.assertGreater(result['travel']['average_speed_kph'], 0)
                self.assertGreater(result['travel']['fuel_l'], 0)

    def test_fuel_feasibility_is_false_when_tank_capacity_is_exceeded(self):
        request = self.request(stock=2000,
                               destinations=[{'id': 'open', 'node': 2924, 'demand': 2000}],
                               terrain_model=True)
        result = simulate(self.graph, request)
        self.assertFalse(result['vehicles'][0]['fuel_feasible'])
        self.assertFalse(result['travel']['fuel_feasible'])
        self.assertEqual(result['vehicles'][0]['remaining_fuel_l'], 0)
        self.assertGreater(result['vehicles'][0]['fuel_used_l'],
                           result['vehicles'][0]['tank_litres'])

    def test_profile_identifies_the_open_parallel_link_after_a_closure(self):
        graph = RoadGraph()
        start = 3215
        original = graph.adj[start][0]
        a, b, length, _ = graph.edges[original]
        end = b if a == start else a
        parallel = len(graph.edges)
        graph.edges.append((a, b, length, 'primary'))
        graph.adj[a].append(parallel)
        graph.adj[b].append(parallel)
        route = graph.shortest(start, end, {original}, include_edges=True)
        self.assertEqual(route['edges'], [parallel])
        self.assertEqual(route['nodes'], [start, end])
        self.assertEqual(graph.shortest(start, end, {original}),
                         {key: route[key] for key in ('distance_m', 'nodes')})

    def test_no_reachable_sites_spend_zero_fuel(self):
        request = {**self.request(terrain_model=True), 'destinations': [{'node': 6, 'demand': 45}]}
        result = simulate(self.graph, request)
        self.assertEqual((result['trips'], result['delivered'], result['unreachable_demand']), (0, 0, 45))
        self.assertEqual(result['travel']['fuel_l'], 0)
        self.assertIsNone(result['travel']['average_speed_kph'])
        self.assertEqual(result['playback']['routes'], {})

    def test_missing_grid_leaves_baseline_available_and_fails_opt_in(self):
        with patch('terrain.TERRAIN_FILE') as path:
            path.read_bytes.side_effect = FileNotFoundError('terrain.json')
            load_terrain.cache_clear()
            self.assertEqual(simulate(self.graph, self.request())['delivered'], 100)
            with self.assertRaisesRegex(ValueError, 'requires the bundled elevation'):
                simulate(self.graph, self.request(terrain_model=True))

    def test_rejects_non_boolean_model_selection(self):
        with self.assertRaisesRegex(ValueError, 'terrain_model must be a boolean'):
            simulate(self.graph, self.request(terrain_model='true'))
