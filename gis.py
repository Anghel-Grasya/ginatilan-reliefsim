"""Read-only GIS presentation metadata; graph IDs always come from Python."""
import hashlib
import json
import math
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def component_sizes(graph):
    seen = set()
    components = []
    for node in range(len(graph.nodes)):
        if node in seen:
            continue
        stack = [node]
        seen.add(node)
        component = []
        while stack:
            current = stack.pop()
            component.append(current)
            for edge_id in graph.adj[current]:
                a, b, *_ = graph.edges[edge_id]
                neighbor = b if a == current else a
                if neighbor not in seen:
                    seen.add(neighbor)
                    stack.append(neighbor)
        components.append(component)
    return sorted(components, key=len, reverse=True)


def world_data(graph):
    """Return unchanged boundary geometry and the engine's own nodes and links."""
    roads_path = ROOT / 'ginatilan_roads_clipped.geojson'
    boundary_path = ROOT / 'ginatilan_boundary.geojson'
    roads = json.loads(roads_path.read_text(encoding='utf-8'))
    boundary = json.loads(boundary_path.read_text(encoding='utf-8'))
    for coordinate in graph.nodes:
        lon, lat = coordinate[:2]
        if not (math.isfinite(lon) and math.isfinite(lat)
                and -180 <= lon <= 180 and -90 <= lat <= 90):
            raise ValueError('Invalid geographic coordinate in bundled roads')
    bounds = {
        'west': min(p[0] for p in graph.nodes),
        'east': max(p[0] for p in graph.nodes),
        'south': min(p[1] for p in graph.nodes),
        'north': max(p[1] for p in graph.nodes),
    }
    components = component_sizes(graph)
    start = next(n for n in components[0] if len(graph.adj[n]) > 2)
    destinations = graph.synthetic_sites(start, None, set())
    end = destinations[-1] if destinations else start
    return {
        'nodes': graph.nodes,
        'edges': graph.edges,
        'boundary': boundary,
        'demo': {'start': start, 'end': end},
        'metadata': {
            'road_features': graph.features,
            'graph_vertices': len(graph.nodes),
            'graph_links': len(graph.edges),
            'road_classes': dict(Counter(
                f.get('properties', {}).get('highway', 'unclassified')
                for f in roads['features'])),
            'component_sizes': [len(c) for c in components],
            'bounds': bounds,
            'origin': [(bounds['west'] + bounds['east']) / 2,
                       (bounds['south'] + bounds['north']) / 2],
            'coordinate_interpretation': 'GeoJSON WGS84 longitude/latitude; no explicit CRS member supplied',
            'elevation': 'Display uses the bundled public Mapzen elevation grid with a flat ground fallback',
            'provenance': {
                'verified_gis_data': 'Bundled feature counts, coordinate ranges, graph IDs and checksums inspected; not field-validated',
                'public_secondary_source_data': 'OpenStreetMap contributors / geoBoundaries, per supplied project documentation',
                'lgu_confirmed_data': 'None supplied',
                'illustrative_assumptions': 'Facility locations, closures, speeds, supplies, fleet and demand',
                'missing_data_awaiting_validation': 'Local elevation accuracy, official facilities, local restrictions, historical demand and fleet records',
            },
            'sha256': {path.name: hashlib.sha256(path.read_bytes()).hexdigest()
                       for path in (roads_path, boundary_path)},
        },
    }


def validate_selection(graph, request, require_end=False):
    """Avoid graph ID coercion and out-of-range browser/engine selections."""
    if not isinstance(request, dict):
        raise ValueError('Expected a JSON object')
    for name in ('start', 'end'):
        value = request.get(name)
        if name == 'end' and value is None and not require_end:
            continue
        if type(value) is not int or not 0 <= value < len(graph.nodes):
            raise ValueError(f'{name} must be a valid integer graph node ID')
    blocked = request.get('blocked', [])
    if not isinstance(blocked, list) or any(
        type(edge) is not int or not 0 <= edge < len(graph.edges)
        for edge in blocked
    ):
        raise ValueError('blocked must contain valid integer graph edge IDs')
