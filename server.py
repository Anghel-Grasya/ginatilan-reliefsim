"""Start with: python server.py — then open http://127.0.0.1:8000"""
import json
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from simulation import RoadGraph,simulate
from gis import world_data, validate_selection

ROOT=Path(__file__).resolve().parent
GRAPH=RoadGraph()
WORLD=world_data(GRAPH)
class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      '.js': 'text/javascript', '.mjs': 'text/javascript',
                      '.geojson': 'application/geo+json'}
    def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(ROOT),**kwargs)
    def do_GET(self):
        if self.path == '/api/world':
            return self.respond(200, WORLD)
        super().do_GET()
    def do_POST(self):
        if self.path not in ('/api/simulate', '/api/route'):return self.respond(404,{'error':'Not found'})
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<100000:return self.respond(400,{'error':'Request too large or empty'})
            request=json.loads(self.rfile.read(length))
            validate_selection(GRAPH, request, require_end=self.path == '/api/route')
            if self.path == '/api/route':
                route = GRAPH.shortest(request['start'], request['end'], set(request.get('blocked', [])))
                response = {'route': route, 'source': 'Python RoadGraph.shortest',
                            'notice': 'Graph connectivity does not establish physical safety or passability.'}
            else:
                response=simulate(GRAPH,request)
            self.respond(200,response)
        except (ValueError,KeyError,TypeError,json.JSONDecodeError) as e:self.respond(400,{'error':str(e)})
    def respond(self,status,data):
        body=json.dumps(data).encode('utf-8')
        self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)

if __name__=='__main__':
    print(f'Loaded {GRAPH.features} road features, {len(GRAPH.nodes)} nodes, {len(GRAPH.edges)} edges')
    print('Open http://127.0.0.1:8000 — press Ctrl+C to stop')
    ThreadingHTTPServer(('127.0.0.1',8000),Handler).serve_forever()
