"""Playback timeline checks against the real Ginatilan graph."""
from collections import defaultdict
import unittest

from simulation import RoadGraph, simulate


class VehicleTimelineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.graph = RoadGraph()

    def run_scenario(self, **overrides):
        return simulate(self.graph, {
            'scenario_id': 'timeline-test', 'start': 3215,
            'destinations': [{'id': 'receiver', 'node': 2924, 'demand': 100}],
            'vehicle': 'truck', 'fleet': 1, 'stock': 100, 'include_playback': True,
            **overrides,
        })

    def test_one_truck_routes_and_all_trip_phases(self):
        result = self.run_scenario(blocked=[4654])
        timeline = result['playback']
        self.assertEqual(timeline['vehicles'], [{'id': 1, 'type': 'truck', 'start_node': 3215}])
        route = timeline['routes']['receiver']
        expected_route = self.graph.shortest(3215, 2924, {4654})
        self.assertEqual(route, {**expected_route, 'return_nodes': expected_route['nodes'][::-1]})
        blocked_pair = set(self.graph.edges[4654][:2])
        self.assertFalse(any({a, b} == blocked_pair for a, b in zip(route['nodes'], route['nodes'][1:])))
        events = timeline['events']
        self.assertEqual([event['type'] for event in events], [
            'LOAD', 'LOAD_COMPLETE', 'DEPART', 'ARRIVE', 'DELIVER', 'RETURN_DEPART', 'RETURN_ARRIVE', 'AVAILABLE',
        ])
        self.assertEqual({(event['vehicle'], event['trip_id'], event['destination_id'], event['quantity'])
                          for event in events
                          if event['type'] in ('LOAD', 'LOAD_COMPLETE', 'DEPART', 'ARRIVE', 'DELIVER')},
                         {(1, 1, 'receiver', 100)})
        self.assertTrue(all(event['quantity'] == 0 for event in events
                            if event['type'] in ('RETURN_DEPART', 'RETURN_ARRIVE', 'AVAILABLE')))
        minutes = [event['minute'] for event in events]
        travel = expected_route['distance_m'] / 1000 / 25 * 60
        for actual, expected in zip(minutes, [0, 4, 4, 4+travel, 7+travel, 7+travel, 7+2*travel, 7+2*travel]):
            self.assertAlmostEqual(actual, expected)
        self.assertEqual(result['makespan_min'], round(minutes[3], 2))
        self.assertEqual(result['delivery_completed_min'], round(minutes[4], 2))
        self.assertEqual(timeline['duration_min'], minutes[-1])

    def test_no_events_or_routes_when_receiver_isolated(self):
        result = self.run_scenario(blocked=[2907, 2908])
        self.assertEqual(result['playback']['duration_min'], 0)
        self.assertEqual(result['playback']['events'], [])
        self.assertEqual(result['playback']['routes'], {})
        self.assertEqual((result['delivered'], result['unused_stock'], result['unreachable_demand']), (0, 100, 100))

    def test_opt_in_preserves_legacy_summary_and_dispatch_events(self):
        result = self.run_scenario()
        previous_contract = self.run_scenario(include_playback=False)
        self.assertEqual({key: value for key, value in result.items() if key != 'playback'}, previous_contract)
        self.assertEqual([event['type'] for event in previous_contract['events']], ['LOAD', 'DEPART', 'ARRIVE_AND_DELIVER'])
        with self.assertRaisesRegex(ValueError, 'boolean'):
            self.run_scenario(include_playback='true')

    def test_concurrent_trucks_reserve_and_deliver_no_more_than_demand(self):
        request = {'destinations': [{'id': 'receiver', 'node': 2924, 'demand': 230}], 'fleet': 2, 'stock': 250}
        result = self.run_scenario(**request)
        events = result['playback']['events']
        self.assertEqual(result, self.run_scenario(**request))
        self.assertEqual([(event['vehicle'], event['quantity']) for event in events
                          if event['type'] == 'DEPART' and event['minute'] == 4], [(1, 100), (2, 100)])
        self.assertEqual([(event['minute'], event['vehicle']) for event in events],
                         sorted((event['minute'], event['vehicle']) for event in events))
        trips = defaultdict(list)
        for event in events:
            trips[event['trip_id']].append(event)
        self.assertEqual(len(trips), result['trips'])
        self.assertTrue(all(len(trip) == 8 for trip in trips.values()))
        self.assertEqual(sum(e['quantity'] for e in events if e['type'] == 'LOAD') + result['unused_stock'], 250)
        self.assertEqual(sum(e['quantity'] for e in events if e['type'] == 'DELIVER'), result['delivered'])
        self.assertEqual(sum(e['type'] == 'RETURN_ARRIVE' for e in events), 3)
        self.assertEqual((result['delivered'], result['unmet'], result['unused_stock']), (230, 0, 20))

    def test_opt_in_timeline_includes_events_after_legacy_limit(self):
        result = self.run_scenario(stock=20000, destinations=[{'node': 2924, 'demand': 20000}])
        self.assertEqual(len(result['events']), 500)
        self.assertEqual(len(result['playback']['events']), 1600)
        self.assertEqual(result['playback']['events'][-1]['type'], 'AVAILABLE')
