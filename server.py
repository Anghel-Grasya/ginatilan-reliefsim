"""Start with: python server.py — then open http://127.0.0.1:8000"""
import csv
import errno
import socket
import json
import os
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote
from simulation import RoadGraph,simulate
from gis import world_data, validate_selection
from lgu_scenario import reference_scenario
from vehicle_data import VEHICLES

ROOT=Path(__file__).resolve().parent
GRAPH=RoadGraph()
WORLD=world_data(GRAPH)
WORLD['vehicles'] = VEHICLES
DASHBOARD = '/Frontend/Dashboard/dashboard.html'
PUBLIC_FILES = {
    '/index.html', '/style.css', '/app.js', '/python-ui.js', '/lgu-ui.js',
    '/ginatilan_boundary.geojson', '/ginatilan_roads_clipped.geojson',
    '/web/places.mjs', '/assets/gis/landmarks.json', '/assets/gis/barangays.geojson', '/Frontend/Live Simulation/location.js',
    '/web/materials.js', '/web/models.js', '/web/local-models.js',
    '/vendor/loaders/GLTFLoader.js', '/vendor/utils/BufferGeometryUtils.js',
    '/assets/models/white-box-truck.glb',
    '/assets/models/silver-sedan-car.glb',
    '/assets/models/delivery-motorcycle-with-box.glb',
    '/assets/models/industrial-metal-warehouse.glb',
    '/assets/models/coconut-palm-tree.glb',
    '/assets/materials/asphalt_04_diff_1k.jpg',
    '/assets/materials/grey_plaster_02_diff_1k.jpg',
    '/assets/materials/corrugated_iron_03_diff_1k.jpg',
    '/assets/materials/grass_path_2_diff_1k.jpg',
    '/assets/materials/asphalt_02_diff_1k.jpg', '/assets/materials/asphalt_02_arm_1k.jpg',
    '/assets/materials/concrete_wall_004_diff_1k.jpg', '/assets/materials/corrugated_iron_diff_1k.jpg',
    '/web/api.js', '/web/scene.js', '/web/geo.mjs', '/web/playback.mjs', '/web/terrain.mjs', '/web/landscape.js',
    '/vendor/three.module.js', '/vendor/OrbitControls.js', '/vendor/THREE-LICENSE.txt',
    '/vendor/lucide.min.js', '/vendor/LUCIDE-LICENSE.txt',
    '/assets/gis/srtm.json', '/assets/gis/terrain.json', '/assets/gis/buildings.geojson', '/assets/gis/ATTRIBUTION.md',
    '/Frontend/about.html', '/Frontend/about-project.css',
    '/Frontend/settings.html', '/Frontend/settings.css', '/Frontend/settings.js',
    '/DEMO_DEC9.md', '/README_START_HERE.txt', '/docs/ARCHITECTURE_AUDIT.md',
    '/docs/TERRAIN_SPEED_FUEL.md',
    '/Frontend/results.html', '/Frontend/run-results.js',
    '/Frontend/comparison.html', '/Frontend/comparison-results.js',
    '/Frontend/mock-data.js', '/Frontend/reliefsim-pages.css',
    '/Frontend/shared.css', '/Frontend/shared.js', '/Frontend/simulation-state.js',
    '/Frontend/stage.css', '/Frontend/stage.js',
    DASHBOARD, '/Frontend/Dashboard/dashboard.css', '/Frontend/Dashboard/dashboard.js',
    '/Frontend/Dashboard/dashboard-fx.css', '/Frontend/Dashboard/hero-fx.js',
    '/Frontend/Dashboard/gis-preview.js',
    '/Frontend/simulationSetup/simulation.html', '/Frontend/simulationSetup/simulation.css',
    '/Frontend/simulationSetup/simulation.js', '/Frontend/simulationSetup/route-preview.js',
    '/Frontend/GIS/gis.html', '/Frontend/GIS/gis.css', '/Frontend/GIS/gis-integration.js',
    '/Frontend/gis-planning.js',
    '/Frontend/Live Simulation/live-simulation.html', '/Frontend/Live Simulation/live-simulation.css',
    '/Frontend/Live Simulation/live-simulation.js',
    '/assets/gis/imagery.json', '/assets/gis/sentinel-2-2021.png',
    '/data/vehicle_evidence/vehicle_profiles.json', '/docs/PAYLOAD_AND_FUEL_MODEL.md',
}


def lgu_folder():
    configured = os.environ.get('RELIEFSIM_LGU_DIR')
    if configured:
        return Path(configured).expanduser()
    private = ROOT / 'data' / 'lgu_private'
    return private if private.is_dir() else ROOT / 'Ginatilan_LGU_Integration_Kit'


class LocalThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = os.name != 'nt'

    def server_bind(self):
        if os.name == 'nt':
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.mjs': 'text/javascript',
                      '.geojson': 'application/geo+json'}
    def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(ROOT),**kwargs)

    def log_message(self, format, *args):
        try:
            super().log_message(format, *args)
        except (BrokenPipeError, ValueError):
            # A closed launcher console must not interrupt a local HTTP response.
            pass

    def end_headers(self):
        path = unquote(self.path.partition('?')[0])
        if self.command in ('GET', 'HEAD') and Path(path).suffix.lower() in {'.html', '.css', '.js', '.mjs'}:
            # Revalidate frontend assets after a branch switch or update.
            self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def send_head(self):
        raw_path, _, query = self.path.partition('?')
        path = unquote(raw_path)
        if path == '/':
            # Preserve bookmarks for the original standalone simulator.
            if {'view', 'scenario'} & parse_qs(query).keys():
                path = '/index.html'
            else:
                self.send_response(302)
                self.send_header('Location', DASHBOARD)
                self.send_header('Content-Length', '0')
                self.end_headers()
                return None
        if path not in PUBLIC_FILES:
            self.send_error(404)
            return None
        file = ROOT / path.lstrip('/')
        if not file.is_file() or file.resolve() != file:
            self.send_error(404)
            return None

        # Serve the allowlisted spelling through the standard GET/HEAD handler.
        original_path = self.path
        try:
            self.path = quote(path)
            return super().send_head()
        finally:
            self.path = original_path

    def do_GET(self):
        if self.path == '/api/world':
            return self.respond(200, WORLD)
        super().do_GET()
    def do_POST(self):
        if self.path not in ('/api/simulate', '/api/route', '/api/lgu'):return self.respond(404,{'error':'Not found'})
        local_lgu = self.path == '/api/lgu'
        if local_lgu:
            port = self.server.server_address[1]
            hosts = {f'127.0.0.1:{port}', f'localhost:{port}'}
            origin = self.headers.get('Origin')
            if self.headers.get('Host') not in hosts or (origin and origin not in {f'http://{host}' for host in hosts}):
                return self.respond(403, {'error': 'Use the localhost dashboard for LGU data'})
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<100000:return self.respond(400,{'error':'Request too large or empty'})
            request=json.loads(self.rfile.read(length))
            if local_lgu:
                return self.respond(200, reference_scenario(GRAPH, WORLD['boundary'], lgu_folder(), request))
            validate_selection(GRAPH, request, require_end=self.path == '/api/route')
            if self.path == '/api/route':
                route = GRAPH.shortest(request['start'], request['end'], set(request.get('blocked', [])))
                response = {'route': route, 'source': 'Python RoadGraph.shortest',
                            'notice': 'Graph connectivity does not establish physical safety or passability.'}
            else:
                response=simulate(GRAPH,request)
            self.respond(200,response)
        except OSError as error:
            if not local_lgu:
                raise
            name = Path(error.filename).name if error.filename else 'source files'
            return self.respond(503, {
                'error': f'Local LGU kit unavailable ({name}). Put the kit in data/lgu_private/ '
                         'or set RELIEFSIM_LGU_DIR. See DEMO_DEC9.md for the required files.',
            })
        except (ValueError,KeyError,TypeError,AttributeError,csv.Error) as error:
            self.respond(400, {'error': str(error)})

    def respond(self,status,data):
        body=json.dumps(data).encode('utf-8')
        self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(body)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(body)

if __name__=='__main__':
    try:
        httpd = LocalThreadingHTTPServer(('127.0.0.1', 8000), Handler)
    except OSError as error:
        if error.errno == errno.EADDRINUSE or getattr(error, 'winerror', None) == 10048:
            raise SystemExit('Port 8000 is already in use; stop the existing server before retrying.') from error
        raise
    print(f'Loaded {GRAPH.features} road features, {len(GRAPH.nodes)} nodes, {len(GRAPH.edges)} edges')
    print('Open http://127.0.0.1:8000 — press Ctrl+C to stop')
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
