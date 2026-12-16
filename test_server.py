"""Exercise actual HTTP requests against the real Python engine and datasets."""
import http.client
import json
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from unittest.mock import patch

from server import GRAPH, WORLD, Handler


class QuietHandler(Handler):
    def log_message(self, *args):
        pass


class APITests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), QuietHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def request(self, path, payload=None, method=None, headers=None, response_header='Content-Type'):
        connection = http.client.HTTPConnection(*self.server.server_address, timeout=5)
        body = None if payload is None else json.dumps(payload)
        connection.request(method or ('GET' if payload is None else 'POST'), path, body,
                           {'Content-Type': 'application/json', **(headers or {})})
        response = connection.getresponse()
        status, header, data = response.status, response.getheader(response_header), response.read()
        connection.close()
        return status, header, data

    def test_frontend_assets_revalidate_after_updates(self):
        for path in ('/Frontend/settings.html', '/Frontend/shared.css', '/Frontend/gis-planning.js', '/web/playback.mjs'):
            status, cache, _ = self.request(path, response_header='Cache-Control')
            self.assertEqual((status, cache), (200, 'no-cache'))

    def test_serve_clipped_srtm_only(self):
        status, header, data = self.request('/assets/gis/srtm.json')
        self.assertEqual(status, 200)
        self.assertIn('application/json', header)
        self.assertEqual(json.loads(data)['granule'], 'G2821149376-LPCLOUD')
        self.assertEqual(self.request('/N09E123.SRTMGL1.hgt/N09E123.hgt')[0], 404)

    def test_world_contract(self):
        status, _, data = self.request('/api/world')
        world = json.loads(data)
        self.assertEqual(status, 200)
        self.assertEqual(world['metadata']['road_features'], 161)
        self.assertEqual(world['nodes'], GRAPH.nodes)
        self.assertEqual(world['edges'], [list(edge) for edge in GRAPH.edges])

    def test_private_kit_and_directory_listings_are_unavailable(self):
        for path in ('/Frontend/', '/Frontend/Dashboard/', '/.git/HEAD', '/server.py', '/simulation.py',
                     '/Frontend/%2e%2e/.git/HEAD', '/Frontend/%2e%2e%5cserver.py',
                     '/Ginatilan_LGU_Integration_Kit/', '/data/lgu_private/',
                     '/Ginatilan_LGU_Integration_Kit/affected_population_odette_2021.csv',
                     '/%47inatilan_LGU_Integration_Kit/affected_population_odette_2021.csv',
                     '/assets/../Ginatilan_LGU_Integration_Kit/scenario_candidate_odette_2021.json'):
            for method in ('GET', 'HEAD'):
                with self.subTest(path=path, method=method):
                    self.assertEqual(self.request(path, method=method)[0], 404)

    def test_reference_requires_local_origin_and_a_local_kit(self):
        payload = {'scenario': 'odette'}
        status, _, _ = self.request('/api/lgu', payload, headers={'Origin': 'https://example.test'})
        self.assertEqual(status, 403)
        status, _, _ = self.request('/api/lgu', payload, headers={'Host': 'example.test'})
        self.assertEqual(status, 403)
        with tempfile.TemporaryDirectory() as empty, patch.dict('os.environ', {'RELIEFSIM_LGU_DIR': empty}):
            status, _, data = self.request('/api/lgu', payload)
        self.assertEqual(status, 503)
        self.assertIn('Local LGU kit unavailable', json.loads(data)['error'])

    def test_demo_route_matches_python_engine(self):
        selection = WORLD['demo']
        status, _, data = self.request('/api/route', selection)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(data)['route'], GRAPH.shortest(selection['start'], selection['end']))

    def test_closure_unreachable_and_reopen(self):
        selection = WORLD['demo']
        blocked = list(GRAPH.adj[selection['start']])
        status, _, data = self.request('/api/route', {**selection, 'blocked': blocked})
        self.assertEqual(status, 200)
        self.assertIsNone(json.loads(data)['route'])
        _, _, data = self.request('/api/route', selection)
        self.assertGreater(json.loads(data)['route']['distance_m'], 0)

    def test_single_real_segment_closure_uses_detour(self):
        # A known secondary-road link on this unchanged dataset's demo route.
        edge = 4654
        a, b, *_ = GRAPH.edges[edge]
        _, _, data = self.request('/api/route', WORLD['demo'])
        baseline = json.loads(data)['route']
        self.assertTrue(any({u, v} == {a, b}
                            for u, v in zip(baseline['nodes'], baseline['nodes'][1:])))
        status, _, data = self.request('/api/route', {**WORLD['demo'], 'blocked': [edge]})
        detour = json.loads(data)['route']
        self.assertEqual(status, 200)
        self.assertGreater(detour['distance_m'], baseline['distance_m'])
        self.assertFalse(any({u, v} == {a, b}
                             for u, v in zip(detour['nodes'], detour['nodes'][1:])))

    def test_original_simulation_through_http(self):
        for strategy in ('nearest', 'priority'):
            with self.subTest(strategy=strategy):
                status, _, data = self.request('/api/simulate', {
                    **WORLD['demo'], 'stock': 500, 'demand': 800, 'fleet': 2, 'strategy': strategy,
                })
                output = json.loads(data)
                self.assertEqual(status, 200)
                self.assertEqual(output['delivered'], 500)
                self.assertEqual(output['unmet'], 300)
                self.assertEqual(sum(e['quantity'] for e in output['events'] if e['type'] == 'ARRIVE_AND_DELIVER'), 500)

    def test_custom_flat_payload_and_pack_mass_change_actual_dispatch(self):
        profile = {'category': 'truck', 'label': 'Custom Truck', 'payload_kg': 1030,
                   'base_speed_kph': 32, 'fuel_l_per_100km': 18}
        request = {'scenario_id': 'custom-flat', 'start': 3215, 'vehicle': 'custom_truck',
                   'vehicle_profile': profile, 'stock': 400, 'fleet': 2, 'pack_kg': 12.5,
                   'include_playback': True, 'destinations': [{'node': 2924, 'demand': 400}]}

        def simulate_request(payload):
            status, _, data = self.request('/api/simulate', payload)
            self.assertEqual(status, 200, data)
            return json.loads(data)

        result = simulate_request(request)
        self.assertEqual((result['delivered'], result['trips'], result['pack_kg']), (400, 5, 12.5))
        self.assertEqual(result['vehicle_profiles']['custom_truck']['capacity_packs'], 82)
        self.assertEqual([vehicle['capacity_packs'] for vehicle in result['vehicles']], [82, 82])
        events = result['playback']['events']
        departures = [event for event in events if event['type'] == 'DEPART']
        self.assertEqual([event['quantity'] for event in departures], [82, 82, 82, 82, 72])
        first_arrival = next(event for event in events if event['type'] == 'ARRIVE')
        distance = result['destinations'][0]['distance_m']
        self.assertAlmostEqual(first_arrival['minute'] - departures[0]['minute'], distance / 1000 / 32 * 60)

        heavy = simulate_request({**request, 'pack_kg': 25})
        bigger = simulate_request({**request, 'vehicle_profile': {**profile, 'payload_kg': 1550}})
        self.assertEqual((heavy['delivered'], heavy['trips']), (400, 10))
        self.assertEqual((bigger['delivered'], bigger['trips']), (400, 4))
        large = simulate_request({**request, 'stock': 100000,
                                  'destinations': [{'node': 2924, 'demand': 100000}]})
        self.assertEqual((large['delivered'], large['unused_stock'], large['trips']), (100000, 0, 1220))
        self.assertEqual(sum(event['quantity'] for event in large['playback']['events']
                             if event['type'] == 'DELIVER'), 100000)
        tiny = {**request, 'vehicle_profile': {**profile, 'payload_kg': 12.5},
                'stock': 100000, 'destinations': [{'node': 2924, 'demand': 100000}]}
        status, _, data = self.request('/api/simulate', tiny)
        self.assertEqual(status, 400)
        self.assertIn('Scenario too large', json.loads(data)['error'])

    def test_custom_vehicle_categories_and_exact_decimal_pack_capacity(self):
        for category, tank in [('car', 50), ('motorcycle', 12)]:
            with self.subTest(category=category):
                vehicle = f'custom_{category}'
                status, _, data = self.request('/api/simulate', {
                    'scenario_id': 'custom-decimal', 'start': 3215, 'vehicle': vehicle,
                    'vehicle_profile': {'category': category, 'label': f'Custom {category}',
                                        'payload_kg': 2.1, 'base_speed_kph': 34.5,
                                        'fuel_l_per_100km': 5.2},
                    'stock': 7, 'pack_kg': .3, 'terrain_model': True, 'include_playback': True,
                    'destinations': [{'node': 2924, 'demand': 7}],
                })
                self.assertEqual(status, 200, data)
                output = json.loads(data)
                self.assertEqual((output['delivered'], output['trips']), (7, 1))
                self.assertEqual(output['playback']['vehicles'][0]['type'], vehicle)
                self.assertEqual(output['vehicles'][0]['tank_litres'], tank)
                self.assertEqual(output['vehicle_profiles'][vehicle]['capacity_packs'], 7)
                self.assertAlmostEqual(output['trip_stats'][0]['cargo_kg'], 2.1)
                self.assertGreater(output['travel']['fuel_l'], 0)

    def test_custom_vehicle_rejects_invalid_inputs_before_dispatch(self):
        profile = {'category': 'truck', 'label': 'Custom Truck', 'payload_kg': 20,
                   'base_speed_kph': 30, 'fuel_l_per_100km': 12}
        request = {**WORLD['demo'], 'vehicle': 'custom_truck', 'vehicle_profile': profile}
        cases = [{**request, 'pack_kg': value} for value in (0, -1, float('nan'), float('inf'))]
        for field in ('payload_kg', 'base_speed_kph', 'fuel_l_per_100km'):
            cases.extend({**request, 'vehicle_profile': {**profile, field: value}}
                         for value in (0, -1, True, float('nan'), float('inf')))
        cases.extend({**request, 'vehicle_profile': invalid} for invalid in
                     (None, {**profile, 'payload_kg': 5}, {**profile, 'category': 'car'}))
        for payload in cases:
            with self.subTest(payload=payload):
                self.assertEqual(self.request('/api/simulate', payload)[0], 400)

    def test_invalid_selections_return_400(self):
        for path, payload in (
            ('/api/route', {'start': 0}),
            ('/api/route', {**WORLD['demo'], 'blocked': [999999]}),
            ('/api/simulate', {'start': -1}),
            ('/api/simulate', []),
        ):
            with self.subTest(path=path, payload=payload):
                self.assertEqual(self.request(path, payload)[0], 400)

    def test_fixed_scenario_contract_keeps_closed_receiver(self):
        payload = {
            'scenario_id': 'isolated-receiver', 'seed': 42,
            'start': WORLD['demo']['start'], 'blocked': [2907, 2908], 'stock': 25,
            'destinations': [{'id': 'receiver-a', 'node': WORLD['demo']['end'], 'demand': 25}],
            'graph_sha256': WORLD['metadata']['sha256']['ginatilan_roads_clipped.geojson'],
        }
        status, content_type, data = self.request('/api/simulate', payload)
        self.assertEqual(status, 200)
        self.assertIn('application/json', content_type)
        output = json.loads(data)
        self.assertEqual(output['scenario_mode'], 'fixed')
        self.assertEqual(output['seed'], 42)
        self.assertEqual(output['unused_stock'], 25)
        self.assertEqual(output['destinations'], [{
            'id': 'receiver-a', 'name': 'Synthetic receiving point at node 2924',
            'node': 2924, 'demand': 25, 'delivered': 0, 'unmet': 25,
            'distance_m': None, 'reachable': False,
        }])
        status, _, data = self.request('/api/simulate', {**payload, 'blocked': []})
        self.assertEqual(status, 200)
        output = json.loads(data)
        self.assertEqual(output['delivered'], 25)
        self.assertTrue(all(event['destination_id'] == 'receiver-a' for event in output['events']))

    def test_invalid_fixed_inputs_return_400_without_falling_back(self):
        site = {'id': 'receiver-a', 'node': WORLD['demo']['end'], 'demand': 25}
        payload = {'scenario_id': 'validate-inputs', 'start': WORLD['demo']['start'], 'destinations': [site]}
        for invalid in (
            {'destinations': None}, {'destinations': []},
            {'destinations': [{**site, 'node': True}]},
            {'destinations': [{**site, 'node': len(GRAPH.nodes)}]},
            {'destinations': [{**site, 'demand': 1.5}]},
            {'destinations': [site, {**site, 'node': 0}]},
            {'destinations': [{**site, 'demand': 100000}, {**site, 'id': 'receiver-b'}]},
            {'seed': False}, {'seed': -1}, {'seed': 2**32}, {'scenario_id': ''},
            {'stock': 3.5}, {'fleet': True}, {'demand': 30}, {'end': site['node']},
            {'graph_sha256': 'different-source'}, {'facility_source': 'lgu_verified'},
        ):
            with self.subTest(invalid=invalid):
                status, _, data = self.request('/api/simulate', {**payload, **invalid})
                self.assertEqual(status, 400)
                self.assertTrue(json.loads(data)['error'])
        status, _, _ = self.request('/api/simulate', {'start': payload['start'], 'scenario_id': 'no-destinations'})
        self.assertEqual(status, 400)

    def test_satellite_imagery_is_served_locally(self):
        status, _, manifest = self.request('/assets/gis/imagery.json')
        self.assertEqual(status, 200)
        filename = json.loads(manifest)['file']
        status, content_type, image = self.request('/assets/gis/' + filename)
        self.assertEqual((status, content_type), (200, 'image/png'))
        self.assertEqual(image[:8], b'\x89PNG\r\n\x1a\n')

    def test_local_scene_modules_are_served(self):
        for path in ('/app.js', '/web/scene.js', '/web/geo.mjs', '/web/api.js',
                     '/web/playback.mjs', '/web/landscape.js', '/vendor/three.module.js', '/vendor/OrbitControls.js'):
            with self.subTest(path=path):
                status, content_type, data = self.request(path)
                self.assertEqual(status, 200)
                self.assertTrue(content_type.startswith('text/javascript'))
                self.assertGreater(len(data), 100)
        status, _, page = self.request('/index.html')
        self.assertEqual(status, 200)
        self.assertIn(b'"three":"./vendor/three.module.js"', page)
        self.assertNotIn(b'<script src="data.js"', page)

    def test_homepage_redirects_to_canonical_dashboard(self):
        dashboard = '/Frontend/Dashboard/dashboard.html'
        for method in ('GET', 'HEAD'):
            with self.subTest(method=method):
                self.assertEqual(self.request('/', method=method, response_header='Location'),
                                 (302, dashboard, b''))
        status, mime, page = self.request(dashboard)
        self.assertEqual((status, mime), (200, 'text/html'))
        self.assertIn(b'/Frontend/Dashboard/dashboard.css', page)
        self.assertIn(b'/Frontend/Dashboard/dashboard.js', page)
        for path in ('/?view=flat', '/?scenario=odette'):
            status, _, page = self.request(path)
            self.assertEqual(status, 200)
            self.assertIn(b'<canvas id="map"', page)

    def test_required_frontend_assets_are_served(self):
        styles = ('/Frontend/shared.css', '/Frontend/Dashboard/dashboard.css',
                  '/Frontend/simulationSetup/simulation.css', '/Frontend/GIS/gis.css',
                  '/Frontend/Live%20Simulation/live-simulation.css', '/Frontend/reliefsim-pages.css',
                  '/Frontend/about-project.css', '/Frontend/settings.css')
        scripts = ('/Frontend/shared.js', '/Frontend/simulation-state.js', '/Frontend/Dashboard/dashboard.js',
                   '/Frontend/simulationSetup/simulation.js', '/Frontend/simulationSetup/route-preview.js',
                   '/Frontend/GIS/gis-integration.js', '/Frontend/Live%20Simulation/live-simulation.js',
                   '/Frontend/mock-data.js', '/Frontend/settings.js', '/vendor/lucide.min.js')
        for paths, mime in ((styles, 'text/css'), (scripts, 'text/javascript')):
            for path in paths:
                with self.subTest(path=path):
                    status, content_type, body = self.request(path)
                    self.assertEqual((status, content_type), (200, mime))
                    self.assertTrue(body)
                    self.assertEqual(self.request(path, method='HEAD'), (200, mime, b''))

    def test_setup_workflow_pages_and_assets_are_served(self):
        for path in (
            '/Frontend/simulationSetup/simulation.html',
            '/Frontend/simulationSetup/route-preview.js',
            '/Frontend/simulation-state.js',
            '/Frontend/gis-planning.js',
            '/Frontend/GIS/gis.html',
            '/Frontend/GIS/gis-integration.js',
            '/Frontend/Live%20Simulation/live-simulation.html',
            '/Frontend/Live%20Simulation/live-simulation.js',
            '/vendor/lucide.min.js',
        ):
            with self.subTest(path=path):
                self.assertEqual(self.request(path)[0], 200)

    def test_results_and_comparison_pages_are_served(self):
        pages = (
            ('/Frontend/results.html', b'Simulation Results'),
            ('/Frontend/comparison.html', b'Scenario Comparison'),
        )
        for path, marker in pages:
            with self.subTest(path=path):
                status, content_type, data = self.request(path)
                self.assertEqual(status, 200)
                self.assertTrue(content_type.startswith('text/html'))
                self.assertIn(marker, data)

        for path in ('/Frontend/mock-data.js', '/Frontend/reliefsim-pages.css'):
            with self.subTest(path=path):
                status, _, data = self.request(path)
                self.assertEqual(status, 200)
                self.assertGreater(len(data), 100)

        self.assertEqual(self.request('/Frontend/private.txt')[0], 404)

    def test_about_project_page_and_public_sources_are_served(self):
        status, content_type, page = self.request('/Frontend/about.html')
        self.assertEqual((status, content_type), (200, 'text/html'))
        for marker in (b'About Ginatilan ReliefSim 3D', b'Project objectives',
                       b'How it works', b'Assumptions and limitations',
                       b'Project team', b'Scenario Comparison',
                       b'aria-current="page"'):
            self.assertIn(marker, page)

        for path, mime in (
            ('/Frontend/about-project.css', 'text/css'),
            ('/Frontend/shared.js', 'text/javascript'),
            ('/assets/gis/ATTRIBUTION.md', 'text/markdown'),
            ('/DEMO_DEC9.md', 'text/markdown'),
            ('/README_START_HERE.txt', 'text/plain'),
            ('/docs/ARCHITECTURE_AUDIT.md', 'text/markdown'),
        ):
            with self.subTest(path=path):
                status, content_type, body = self.request(path)
                self.assertEqual(status, 200)
                self.assertTrue(content_type.startswith(mime))
                self.assertTrue(body)

        for path in ('/server.py', '/simulation.py', '/Frontend/private.txt'):
            with self.subTest(private_path=path):
                self.assertEqual(self.request(path)[0], 404)

    def test_all_frontend_pages_serve_navigation_in_the_html(self):
        pages = (
            '/Frontend/Dashboard/dashboard.html',
            '/Frontend/simulationSetup/simulation.html',
            '/Frontend/GIS/gis.html',
            '/Frontend/Live%20Simulation/live-simulation.html',
            '/Frontend/results.html', '/Frontend/comparison.html',
            '/Frontend/about.html', '/Frontend/settings.html',
        )
        for path in pages:
            with self.subTest(path=path):
                status, _, body = self.request(path)
                self.assertEqual(status, 200)
                sidebar = body.split(b'<aside class="sidebar" id="sidebar">', 1)[1].split(b'</aside>', 1)[0]
                self.assertEqual(sidebar.count(b'aria-current="page"'), 1)
                self.assertIn(f'href="{path}" aria-current="page"'.encode(), sidebar)
                for link in pages:
                    self.assertIn(f'href="{link}"'.encode(), sidebar)

    def test_fixed_playback_has_python_route_and_delivery_after_arrival(self):
        request = {
            'scenario_id': 'http-playback', 'start': 3215, 'destinations': [{'node': 2924, 'demand': 100}],
            'stock': 100, 'fleet': 1, 'include_playback': True,
        }
        status, _, data = self.request('/api/simulate', request)
        self.assertEqual(status, 200)
        timeline = json.loads(data)['playback']
        self.assertEqual(timeline['routes']['synthetic-node-2924']['nodes'], GRAPH.shortest(3215, 2924)['nodes'])
        phase = {event['type']: event['minute'] for event in timeline['events']}
        self.assertAlmostEqual(phase['DELIVER'] - phase['ARRIVE'], 3.0)
        self.assertEqual(phase['RETURN_ARRIVE'], timeline['duration_min'])


if __name__ == '__main__':
    unittest.main()
