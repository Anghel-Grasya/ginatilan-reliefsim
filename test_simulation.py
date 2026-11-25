import unittest
from simulation import RoadGraph,simulate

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
    def test_bad_vehicle(self):
        with self.assertRaises(ValueError):simulate(self.graph,{'start':self.start,'vehicle':'aircraft'})

if __name__=='__main__':unittest.main()
