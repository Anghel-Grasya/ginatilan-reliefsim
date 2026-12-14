"""Regression coverage for paired runs on the bundled road graph."""
import json
from pathlib import Path
import unittest

from simulation import RoadGraph, simulate


SCENARIO_PATH = Path(__file__).parent / 'experiments/scenarios/ginatilan-synthetic-v1.json'


class FixedScenarioTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.graph = RoadGraph()

    def setUp(self):
        self.scenario = json.loads(SCENARIO_PATH.read_text(encoding='utf-8'))

    def run_scenario(self, **overrides):
        return simulate(self.graph, {**self.scenario, **overrides})

    def test_identical_input_reproduces_entire_result_and_leaves_input_intact(self):
        original = json.dumps(self.scenario)
        request = {**self.scenario, 'seed': 17, 'blocked': [2908, 2907, 2907]}
        result = simulate(self.graph, request)
        self.assertEqual(result, simulate(RoadGraph(), request))
        self.assertEqual(result, self.run_scenario(seed=17, blocked=[2907, 2908]))
        self.assertEqual({**result, 'seed': 8}, self.run_scenario(seed=8, blocked=[2907, 2908]))
        self.assertEqual(result['seed'], 17)
        self.assertEqual(result['blocked'], [2907, 2908])
        self.assertEqual(result['scenario_id'], self.scenario['scenario_id'])
        self.assertEqual(result['graph_sha256'], self.scenario['graph_sha256'])
        self.assertEqual(result['facility_source'], 'synthetic')
        self.assertEqual(json.dumps(self.scenario), original)

    def test_paired_runs_vary_only_policy_or_closure(self):
        expected = [(site['id'], site['node'], site['demand']) for site in self.scenario['destinations']]
        baseline = self.run_scenario()
        priority = self.run_scenario(strategy='priority')
        detour = self.run_scenario(blocked=[4654])
        for result in (baseline, priority, detour):
            with self.subTest(strategy=result['strategy'], blocked=result['blocked']):
                self.assertEqual([(site['id'], site['node'], site['demand']) for site in result['destinations']], expected)
                for field in ('start', 'vehicle', 'fleet', 'stock', 'seed'):
                    self.assertEqual(result[field], self.scenario[field])
        self.assertNotEqual(baseline['trips'], priority['trips'])
        self.assertGreater(baseline['destinations'][0]['distance_m'], 0)
        self.assertGreater(detour['destinations'][0]['distance_m'], baseline['destinations'][0]['distance_m'])
        self.assertGreater(detour['makespan_min'], baseline['makespan_min'])
        self.assertEqual(self.run_scenario(), baseline)

    def test_isolated_receiving_site_keeps_all_its_demand_unmet(self):
        baseline = self.run_scenario(stock=800)
        isolated = self.run_scenario(stock=800, blocked=[2907, 2908])
        receiver = isolated['destinations'][0]
        self.assertEqual(baseline['destinations'][0]['delivered'], 114)
        self.assertFalse(receiver['reachable'])
        self.assertIsNone(receiver['distance_m'])
        self.assertEqual(receiver['delivered'], 0)
        self.assertEqual(receiver['unmet'], 114)
        self.assertEqual(isolated['unreachable_demand'], 114)
        self.assertEqual(isolated['delivered'], 686)
        self.assertEqual(isolated['unused_stock'], 114)
        self.assertEqual(isolated['unmet'], 114)
        self.assertNotIn(receiver['id'], [event['destination_id'] for event in isolated['events']])

    def test_all_receivers_unreachable_return_results_without_dispatches(self):
        result = self.run_scenario(blocked=list(self.graph.adj[self.scenario['start']]))
        self.assertEqual(len(result['destinations']), 4)
        self.assertTrue(all(not receiver['reachable'] for receiver in result['destinations']))
        self.assertEqual((result['delivered'], result['unmet'], result['unused_stock']), (0, 800, 500))
        self.assertEqual((result['trips'], result['makespan_min'], result['events']), (0, 0.0, []))

    def test_stock_demand_and_deliveries_balance_under_both_policies(self):
        for strategy in ('nearest', 'priority'):
            for stock in (0, 500, 900):
                with self.subTest(strategy=strategy, stock=stock):
                    result = self.run_scenario(strategy=strategy, stock=stock, blocked=[2907, 2908])
                    self.assertEqual(result['delivered'] + result['unused_stock'], stock)
                    self.assertEqual(result['delivered'] + result['unmet'], result['demand'])
                    self.assertEqual(result['unmet'], sum(site['unmet'] for site in result['destinations']))
                    self.assertEqual(result['event_count'], result['trips'] * 3)
                    self.assertEqual(len(result['events']), result['event_count'])
                    for phase in ('LOAD', 'DEPART', 'ARRIVE_AND_DELIVER'):
                        self.assertEqual(result['delivered'], sum(e['quantity'] for e in result['events'] if e['type'] == phase))
                    for site in result['destinations']:
                        delivered = sum(e['quantity'] for e in result['events']
                                        if e['type'] == 'ARRIVE_AND_DELIVER' and e['destination_id'] == site['id'])
                        self.assertEqual(delivered, site['delivered'])
                        self.assertEqual(delivered + site['unmet'], site['demand'])

    def test_exact_event_ties_keep_departure_before_arrival(self):
        result = self.run_scenario(stock=200, destinations=[{'node': self.scenario['start'], 'demand': 200}])
        self.assertEqual(result['destinations'][0]['id'], 'synthetic-node-3215')
        self.assertEqual([(e['minute'], e['vehicle'], e['type']) for e in result['events']], [
            (0.0, 1, 'LOAD'), (0.0, 2, 'LOAD'),
            (4.0, 1, 'DEPART'), (4.0, 1, 'ARRIVE_AND_DELIVER'),
            (4.0, 2, 'DEPART'), (4.0, 2, 'ARRIVE_AND_DELIVER'),
        ])

    def test_truncated_event_slice_does_not_change_full_run_totals(self):
        result = self.run_scenario(stock=20000, destinations=[{'node': 2924, 'demand': 20000}])
        self.assertEqual(result['delivered'], 20000)
        self.assertEqual(result['event_count'], 600)
        self.assertEqual(len(result['events']), 500)

    def test_legacy_examples_hold_site_ids_and_demands_stable(self):
        request = {'start': 3215, 'end': 2924, 'terrain_model': False}
        baseline = simulate(self.graph, request)
        closed = simulate(self.graph, {**request, 'blocked': [2907, 2908]})
        self.assertEqual(baseline['scenario_mode'], 'example')
        self.assertEqual((baseline['delivered'], baseline['trips']), (500, 6))
        self.assertGreater(baseline['makespan_min'], 0)
        self.assertGreater(baseline['fuel_consumed_l'], 0)
        self.assertEqual([(s['id'], s['node'], s['demand']) for s in closed['destinations']],
                         [(s['id'], s['node'], s['demand']) for s in baseline['destinations']])
        self.assertEqual(closed['destinations'][0]['node'], request['end'])
        self.assertEqual(closed['destinations'][0]['unmet'], 114)
        self.assertFalse(closed['destinations'][0]['reachable'])

    def test_legacy_request_keeps_a_receiver_in_a_disconnected_component(self):
        from gis import component_sizes

        node = component_sizes(self.graph)[1][0]
        result = simulate(self.graph, {'start': 3215, 'end': node})
        receiver = result['destinations'][0]
        self.assertEqual(receiver['node'], node)
        self.assertIsNone(receiver['distance_m'])
        self.assertEqual(receiver['unmet'], receiver['demand'])


if __name__ == '__main__':
    unittest.main()
