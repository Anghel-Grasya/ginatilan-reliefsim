import unittest
from simulation import CAPACITY, RoadGraph, simulate

class EngineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.graph=RoadGraph()
        cls.start=next(n for n in range(len(cls.graph.nodes)) if len(cls.graph.adj[n])>2)
    def test_geometry_loaded(self):
        self.assertEqual(self.graph.features,161)
        self.assertGreater(len(self.graph.edges),100)
    def test_same_point(self):
        self.assertEqual(self.graph.shortest(self.start,self.start)['distance_m'],0)
    def test_event_conservation(self):
        r=simulate(self.graph,{'start':self.start,'stock':500,'demand':800,'fleet':2})
        self.assertEqual(r['delivered'],500)
        self.assertEqual(r['unmet'],300)
        self.assertEqual(r['unused_stock'],0)
        self.assertEqual(sum(x['quantity'] for x in r['events'] if x['type']=='ARRIVE_AND_DELIVER'),500)
        self.assertTrue(all(r['events'][i]['minute']<=r['events'][i+1]['minute'] for i in range(len(r['events'])-1)))
    def test_demand_limit(self):
        r=simulate(self.graph,{'start':self.start,'stock':900,'demand':200,'fleet':2})
        self.assertEqual(r['delivered'],200)
        self.assertEqual(r['unmet'],0)
        self.assertEqual(r['unused_stock'],700)
    def test_vehicle_profiles_and_terrain_adjust_speed_and_fuel(self):
        flat_speed, flat_time, flat_fuel = self.graph.edge_metrics(1000, 'residential', 0.0, 'l300')
        uphill_speed, uphill_time, uphill_fuel = self.graph.edge_metrics(1000, 'residential', 0.08, 'l300')
        self.assertLess(uphill_speed, flat_speed)
        self.assertGreater(uphill_time, flat_time)
        self.assertGreater(uphill_fuel, flat_fuel)
        empty_speed, _, empty_fuel = self.graph.edge_metrics(
            1000, 'secondary', 0.0, 'l300', load_kg=0)
        loaded_speed, _, loaded_fuel = self.graph.edge_metrics(
            1000, 'secondary', 0.0, 'l300', load_kg=CAPACITY['l300'] * 10)
        self.assertLess(loaded_speed, empty_speed)
        self.assertGreater(loaded_fuel, empty_fuel)
        track_speed, _, track_fuel = self.graph.edge_metrics(
            1000, 'track', 0.0, 'l300', load_kg=0)
        self.assertLess(track_speed, empty_speed)
        self.assertGreater(track_fuel, empty_fuel)
        truck = self.graph.edge_metrics(1000, 'residential', 0.0, 'six_wheeler')
        self.assertLess(truck[0], flat_speed)
        self.assertGreater(truck[2], flat_fuel)

    def test_expanded_vehicle_outputs_include_route_and_fuel_metrics(self):
        destination = self.graph.synthetic_sites(self.start, None, set())[0]
        result = simulate(self.graph, {
            'scenario_id': 'expanded-vehicle-test',
            'start': self.start,
            'destinations': [{'id': 'receiver', 'node': destination, 'demand': 1}],
            'stock': 1,
            'fleet': 1,
            'vehicle': 'six_wheeler',
            'include_playback': True,
        })
        site = result['destinations'][0]
        self.assertEqual(result['vehicle_label'], 'Isuzu 6-Wheeler Cargo Truck')
        self.assertEqual(result['fuel_consumed_l'], result['fuel_used_l'])
        self.assertGreater(site['travel_min'], 0)
        self.assertGreater(site['average_speed_kph'], 0)
        self.assertGreater(site['fuel_l'], 0)

    def test_bad_vehicle(self):
        with self.assertRaises(ValueError):simulate(self.graph,{'start':self.start,'vehicle':'aircraft'})

if __name__=='__main__':unittest.main()
