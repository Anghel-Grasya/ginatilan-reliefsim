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


class BrokenLogHandler(Handler):
    def log_message(self, *args):
        raise BrokenPipeError('Console output is closed')


class QuietErrorHTTPServer(ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        self.logging_error_reported = True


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

    def test_world_contract(self):
        status, _, data = self.request('/api/world')
        world = json.loads(data)
        self.assertEqual(status, 200)
        self.assertEqual(world['metadata']['road_features'], 161)
        self.assertEqual(world['nodes'], GRAPH.nodes)
        self.assertEqual(world['edges'], [list(edge) for edge in GRAPH.edges])
        self.assertEqual(world['vehicle_profiles']['l300']['max_payload_kg'], 1200)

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

    def test_payload_metrics_are_returned_and_invalid_pack_weight_is_rejected(self):
        payload = {
            'scenario_id': 'http-payload-metrics', 'start': 3215,
            'destinations': [{'id': 'receiver', 'node': 2924, 'demand': 70}],
            'vehicle': 'elf_van', 'fleet': 1, 'stock': 70, 'pack_weight_kg': 12.5,
            'include_playback': True,
        }
        status, _, data = self.request('/api/simulate', payload)
        self.assertEqual(status, 200)
        result = json.loads(data)
        trip = result['trip_metrics'][0]
        self.assertEqual(result['vehicle_label'], 'Isuzu Elf Closed Van')
        self.assertEqual(trip['cargo_weight_kg'], 875.0)
        self.assertAlmostEqual(trip['return_fuel_l'], result['return_fuel_l'], delta=0.01)
        self.assertEqual(trip['total_fuel_l'], trip['outbound_fuel_l'] + trip['return_fuel_l'])
        self.assertEqual(result['fuel_consumed_l'], result['outbound_fuel_l'] + result['return_fuel_l'])
        status, _, data = self.request('/api/simulate', {**payload, 'pack_weight_kg': 0})
        self.assertEqual(status, 400)
        self.assertIn('pack_weight_kg', json.loads(data)['error'])

    def test_api_splits_payload_over_limit_and_rejects_an_indivisible_overweight_pack(self):
        payload = {
            'scenario_id': 'http-payload-split', 'start': 3215,
            'destinations': [{'id': 'receiver', 'node': 2924, 'demand': 80}],
            'vehicle': 'l300', 'fleet': 1, 'stock': 80, 'pack_weight_kg': 10,
            'max_payload_kg': 500, 'terrain_model': False, 'include_playback': True,
        }
        status, _, data = self.request('/api/simulate', payload)
        self.assertEqual(status, 200)
        result = json.loads(data)
        self.assertEqual([trip['packs'] for trip in result['trip_metrics']], [50, 30])
        self.assertEqual(result['vehicle_profile']['max_payload_kg'], 500)
        self.assertEqual(result['destinations'][0]['delivered'], 80)
        self.assertTrue(all(trip['cargo_weight_kg'] <= trip['max_payload_kg']
                            for trip in result['trip_metrics']))
        status, _, data = self.request('/api/simulate', {
            **payload, 'pack_weight_kg': 10, 'max_payload_kg': 9,
        })
        self.assertEqual(status, 400)
        self.assertIn('cannot carry one relief pack', json.loads(data)['error'])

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
            'distance_m': None, 'reachable': False, 'travel_min': None,
            'average_speed_kph': None, 'fuel_l': None,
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

    def test_homepage_redirects_to_simulation_setup(self):
        dashboard = '/Frontend/Dashboard/dashboard.html'
        setup = '/Frontend/simulationSetup/simulation.html'
        for method in ('GET', 'HEAD'):
            with self.subTest(method=method):
                self.assertEqual(self.request('/', method=method, response_header='Location'),
                                 (302, setup, b''))
        status, mime, page = self.request(setup)
        self.assertEqual((status, mime), (200, 'text/html'))
        self.assertIn(b'Choose a vehicle below in Simulation Setup', page)
        status, mime, page = self.request(dashboard)
        self.assertEqual((status, mime), (200, 'text/html'))
        self.assertIn(b'/Frontend/Dashboard/dashboard.css', page)
        self.assertIn(b'/Frontend/Dashboard/dashboard.js', page)
        for path in ('/?view=flat', '/?scenario=odette'):
            status, _, page = self.request(path)
            self.assertEqual(status, 200)
            self.assertIn(b'<canvas id="map"', page)

    def test_closed_console_does_not_prevent_http_response(self):
        server = QuietErrorHTTPServer(('127.0.0.1', 0), BrokenLogHandler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            connection = http.client.HTTPConnection(*server.server_address, timeout=5)
            connection.request('GET', '/')
            response = connection.getresponse()
            body = response.read()
            connection.close()
            self.assertEqual((response.status, response.getheader('Location'), body),
                             (302, '/Frontend/simulationSetup/simulation.html', b''))
            self.assertTrue(getattr(server, 'logging_error_reported', False))
        finally:
            server.shutdown()
            server.server_close()
            thread.join()

    def test_static_pages_ignore_stale_browser_cache(self):
        setup = '/Frontend/simulationSetup/simulation.html'
        status, cache_control, page = self.request(
            setup,
            headers={'If-Modified-Since': 'Wed, 31 Dec 2099 23:59:59 GMT'},
            response_header='Cache-Control',
        )
        self.assertEqual(status, 200)
        self.assertEqual(cache_control, 'no-store')
        self.assertIn(b'Toyota Hilux Pickup', page)

    def test_required_frontend_assets_are_served(self):
        styles = ('/Frontend/shared.css', '/Frontend/Dashboard/dashboard.css',
                  '/Frontend/simulationSetup/simulation.css', '/Frontend/GIS/gis.css',
                  '/Frontend/Live%20Simulation/live-simulation.css', '/Frontend/reliefsim-pages.css',
                  '/Frontend/about-project.css')
        scripts = ('/Frontend/shared.js', '/Frontend/simulation-state.js', '/Frontend/Dashboard/dashboard.js',
                   '/Frontend/simulationSetup/simulation.js', '/Frontend/simulationSetup/route-preview.js',
                   '/Frontend/GIS/gis-integration.js', '/Frontend/Live%20Simulation/live-simulation.js',
                   '/Frontend/mock-data.js', '/vendor/lucide.min.js')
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
