"""GIS road graph and deterministic discrete-event relief logistics engine.
Real road geometry; illustrative demand, vehicles, sites and travel speeds.
Requires Python standard library only.
"""
import hashlib
import json, math, heapq, pathlib
from collections import defaultdict

from gis import validate_selection
from terrain import (TerrainModel, flat_leg, trip_fuel_breakdown_l, GRADE_WINDOW_M,
                     FUEL_L_PER_100KM, fuel_grade_factor, road_fuel_factor,
                     road_speed_factor, speed_factor, load_speed_factor,
                     speed_fuel_factor, load_fraction_factor, TERRAIN_SENSITIVITY)

ROOT=pathlib.Path(__file__).resolve().parent
PACK_WEIGHT_KG = 10.0
MIN_PACK_WEIGHT_KG = 0.1
MAX_PACK_WEIGHT_KG = 100.0
VEHICLES = {
    'truck': {'label': 'Truck', 'capacity': 100, 'speed': 25.0, 'max_payload_kg': 5000.0},
    'elf_van': {'label': 'Isuzu Elf Closed Van', 'capacity': 140, 'speed': 40.0, 'max_payload_kg': 2000.0},
    'l300': {'label': 'Mitsubishi L300 FB', 'capacity': 60, 'speed': 45.0, 'max_payload_kg': 1200.0},
    'elf_dropside': {'label': 'Isuzu Elf Dropside', 'capacity': 120, 'speed': 40.0, 'max_payload_kg': 2000.0},
    'six_wheeler': {'label': 'Isuzu 6-Wheeler Cargo Truck', 'capacity': 250, 'speed': 35.0, 'max_payload_kg': 5000.0},
    'hilux': {'label': 'Toyota Hilux Pickup', 'capacity': 45, 'speed': 50.0, 'max_payload_kg': 1000.0},
    'innova': {'label': 'Toyota Innova', 'capacity': 35, 'speed': 50.0, 'max_payload_kg': 500.0},
    'vios': {'label': 'Toyota Vios', 'capacity': 20, 'speed': 50.0, 'max_payload_kg': 350.0},
    'car': {'label': 'Car', 'capacity': 30, 'speed': 35.0, 'max_payload_kg': 350.0},
    'motorcycle': {'label': 'Motorcycle', 'capacity': 10, 'speed': 30.0, 'max_payload_kg': 100.0},
}
SPEED = {key: vehicle['speed'] for key, vehicle in VEHICLES.items()}
CAPACITY = {key: vehicle['capacity'] for key, vehicle in VEHICLES.items()}

def distance_m(a,b):
    rad=math.pi/180
    return 6371000*math.hypot((b[1]-a[1])*rad, math.cos((a[1]+b[1])*rad/2)*(b[0]-a[0])*rad)

def lines(g):
    if not g:return []
    if g['type']=='LineString':return [g['coordinates']]
    if g['type']=='MultiLineString':return g['coordinates']
    if g['type']=='GeometryCollection':return sum((lines(x) for x in g['geometries']),[])
    return []

class RoadGraph:
    def __init__(self,path=None):
        source = (pathlib.Path(path) if path else ROOT / 'ginatilan_roads_clipped.geojson').read_bytes()
        geo = json.loads(source.decode('utf-8'))
        self.source_sha256 = hashlib.sha256(source).hexdigest()
        self.features=len(geo['features']);self.nodes=[];self.edges=[];self.adj=defaultdict(list)
        self._elevations=None
        try:self.terrain=TerrainModel.load()
        except (OSError,ValueError,KeyError):self.terrain=None  # flat-speed fallback
        lookup={}
        def node(c):
            key=(round(c[0],7),round(c[1],7))
            if key not in lookup:lookup[key]=len(self.nodes);self.nodes.append(c)
            return lookup[key]
        for f in geo['features']:
            for line in lines(f['geometry']):
                for a,b in zip(line,line[1:]):
                    u,v=node(a),node(b)
                    if u==v:continue
                    edge=len(self.edges);m=distance_m(self.nodes[u],self.nodes[v]);highway=f.get('properties',{}).get('highway','unclassified')
                    self.edges.append((u,v,m,highway));self.adj[u].append(edge);self.adj[v].append(edge)
    def node_elevations(self):
        # Metres per node from the bundled terrain grid; computed once, then shared.
        if self._elevations is None:
            self._elevations=self.terrain.node_elevations(self.nodes) if self.terrain else [None]*len(self.nodes)
        return self._elevations
    def path_distance(self,path):
        distance=0.0
        for a,b in zip(path,path[1:]):
            lengths=[self.edges[e][2] for e in self.adj[a] if set(self.edges[e][:2])=={a,b}]
            if not lengths:raise ValueError('Route contains nodes that are not joined by a graph link')
            distance+=min(lengths)
        return distance
    def edge_metrics(self, distance, highway, grade, vehicle, load_kg=None, pack_weight_kg=PACK_WEIGHT_KG,
                     max_payload_kg=None):
        if vehicle not in VEHICLES:
            raise ValueError('Unknown vehicle')
        rated_payload_kg = VEHICLES[vehicle]['max_payload_kg'] if max_payload_kg is None else max_payload_kg
        capacity_kg = (min(rated_payload_kg, CAPACITY[vehicle] * pack_weight_kg)
                       if max_payload_kg is None else rated_payload_kg)
        load_kg = capacity_kg if load_kg is None else load_kg
        speed = (SPEED[vehicle] * load_speed_factor(vehicle, load_kg, capacity_kg)
                 * speed_factor(vehicle, grade) * road_speed_factor(highway))
        fuel = (distance / 100000 * FUEL_L_PER_100KM[vehicle]
                * load_fraction_factor(vehicle, load_kg, capacity_kg)
                * fuel_grade_factor(vehicle, grade) * road_fuel_factor(highway)
                * speed_fuel_factor(vehicle, SPEED[vehicle], speed))
        return speed, distance / 1000 / speed * 60, fuel
    def shortest(self,start,end,blocked=frozenset(),vehicle='truck',terrain_model=True):
        if start<0 or start>=len(self.nodes) or end<0 or end>=len(self.nodes):raise ValueError('Invalid map point')
        if vehicle not in VEHICLES:
            raise ValueError('Unknown vehicle')
        if type(terrain_model) is not bool:
            raise ValueError('terrain_model must be a boolean')
        max_payload_kg = VEHICLES[vehicle]['max_payload_kg']
        rated_load_kg = min(CAPACITY[vehicle] * PACK_WEIGHT_KG, max_payload_kg)
        use_terrain = terrain_model and self.terrain is not None
        elevations = self.node_elevations() if use_terrain else None
        dist={start:0.0};distance={start:0.0};prev={};h=[(0.0,start)]
        while h:
            cost,u=heapq.heappop(h)
            if cost>dist.get(u,math.inf):continue
            if u==end:
                path=[end]
                while path[-1]!=start:path.append(prev[path[-1]])
                path.reverse()
                distance_m = distance[end]
                leg = (self.terrain.leg(self, path, vehicle, SPEED[vehicle], rated_load_kg, max_payload_kg)
                       if use_terrain else flat_leg(distance_m, SPEED[vehicle], vehicle,
                                                    rated_load_kg, max_payload_kg))
                fuel = trip_fuel_breakdown_l(vehicle, max_payload_kg, rated_load_kg, leg)
                return {
                    'distance_m': round(distance_m, 2), 'nodes': path,
                    'travel_min': leg['out_min'],
                    'average_speed_kph': round(distance_m / 1000 / leg['out_min'] * 60, 2)
                    if leg['out_min'] else 0.0,
                    'fuel_l': round(fuel['outbound_l'], 2),
                }
            for eid in self.adj[u]:
                if eid in blocked:continue
                a,b,m,highway=self.edges[eid];v=b if u==a else a
                if use_terrain:
                    z_from = elevations[u] if elevations[u] is not None else 0.0
                    z_to = elevations[v] if elevations[v] is not None else 0.0
                    _, edge_minutes, _ = self.edge_metrics(
                        m, highway, (z_to-z_from)/m, vehicle, rated_load_kg,
                        PACK_WEIGHT_KG, max_payload_kg)
                    edge_cost = edge_minutes
                else:
                    edge_cost = m
                if cost+edge_cost<dist.get(v,math.inf):
                    dist[v]=cost+edge_cost;distance[v]=distance[u]+m;prev[v]=u
                    heapq.heappush(h,(dist[v],v))
        return None
    def synthetic_sites(self,start,end,blocked,count=4):
        # Fixed, deterministic sample graph nodes. No sites claimed as real facilities.
        distances={start:0.0};heap=[(0.0,start)]
        while heap:
            cost,u=heapq.heappop(heap)
            if cost>distances[u]:continue
            for eid in self.adj[u]:
                if eid in blocked:continue
                a,b,m,_=self.edges[eid];v=b if u==a else a
                if cost+m<distances.get(v,math.inf):
                    distances[v]=cost+m;heapq.heappush(heap,(cost+m,v))
        possible=sorted((d,n) for n,d in distances.items() if d>150)
        chosen=[]
        if end is not None and end in distances and end!=start:chosen.append(end)
        for frac in (0.25,0.5,0.75,0.95):
            if not possible:break
            n=possible[round((len(possible)-1)*frac)][1]
            if n not in chosen:chosen.append(n)
        return chosen[:count]

def _integer(value, field, minimum, maximum):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError(f'{field} must be an integer from {minimum} to {maximum}')
    return value


def _label(value, field):
    if not isinstance(value, str) or not 1 <= len(value) <= 100 or value.strip() != value:
        raise ValueError(f'{field} must be a nonempty string up to 100 characters without surrounding whitespace')
    return value


def _fixed_destinations(graph, request):
    if request.get('end') is not None:
        raise ValueError('Use destinations or end, not both')
    if request.get('facility_source', 'synthetic') != 'synthetic':
        raise ValueError('Only synthetic facilities are supported without an LGU-verified dataset')
    if request.get('graph_sha256', graph.source_sha256) != graph.source_sha256:
        raise ValueError('graph_sha256 does not match the road graph snapshot')
    receivers = request.get('destinations')
    if not isinstance(receivers, list) or not receivers:
        raise ValueError('destinations must be a nonempty array')
    destinations = []
    seen = set()
    for i, receiver in enumerate(receivers):
        if not isinstance(receiver, dict):
            raise ValueError(f'destinations[{i}] must be an object')
        field = f'destinations[{i}]'
        node = _integer(receiver.get('node'), f'{field}.node', 0, len(graph.nodes) - 1)
        demand = _integer(receiver.get('demand'), f'{field}.demand', 0, 100000)
        # The bundled examples carry no verified facility records.
        if receiver.get('facility_source', 'synthetic') != 'synthetic':
            raise ValueError(f'{field}.facility_source must be synthetic')
        identity = _label(receiver.get('id', f'synthetic-node-{node}'), f'{field}.id')
        name = _label(receiver.get('name', f'Synthetic receiving point at node {node}'), f'{field}.name')
        if identity in seen:
            raise ValueError(f'Duplicate destination ID: {identity}')
        seen.add(identity)
        destinations.append({'id': identity, 'name': name, 'node': node, 'demand': demand})
    demand = _integer(sum(site['demand'] for site in destinations), 'total destination demand', 0, 100000)
    if 'demand' in request and _integer(request['demand'], 'demand', 0, 100000) != demand:
        raise ValueError('demand must equal the sum of destination demand')
    return destinations, demand


def _example_destinations(graph, start, end, demand):
    # Select baseline sites once on the open graph. Closures only change routes.
    sites = graph.synthetic_sites(start, end, frozenset())
    if end is not None and end != start and end not in sites:
        sites = [end, *sites[:3]]
    if not sites:
        raise ValueError('No example destinations. Choose a connected origin or pass fixed destinations.')
    weights = [2, 5, 3, 4][:len(sites)]
    total_weight = sum(weights)
    needs = [demand * weight // total_weight for weight in weights]
    needs[-1] += demand - sum(needs)
    return [
        {'id': f'synthetic-node-{node}', 'name': f'Example receiving point {i + 1} (synthetic)',
         'node': node, 'demand': need}
        for i, (node, need) in enumerate(zip(sites, needs))
    ]


def simulate(graph, req):
    """Run the same dispatch engine with explicit or open-network example demand."""
    include_playback = req.get('include_playback', False)
    if type(include_playback) is not bool:
        raise ValueError('include_playback must be a boolean')
    fixed = 'destinations' in req or 'scenario_id' in req
    scenario = {}
    if fixed:
        validate_selection(graph, req)
        start = req['start']
        blocked = set(req.get('blocked', []))
        stock = _integer(req.get('stock', 500), 'stock', 0, 100000)
        fleet_count = _integer(req.get('fleet', 2), 'fleet', 1, 10)
        scenario = {
            'scenario_id': _label(req.get('scenario_id'), 'scenario_id'),
            'seed': _integer(req.get('seed', 0), 'seed', 0, 2**32 - 1),
        }
        destinations, demand = _fixed_destinations(graph, req)
    else:
        start = int(req['start'])
        end = int(req['end']) if req.get('end') is not None else None
        blocked = {int(edge) for edge in req.get('blocked', [])}
        if any(edge < 0 or edge >= len(graph.edges) for edge in blocked):
            raise ValueError('Unknown blocked edge')
        stock = _integer(int(req.get('stock', 500)), 'stock', 0, 100000)
        demand = _integer(int(req.get('demand', 800)), 'demand', 0, 100000)
        fleet_count = _integer(int(req.get('fleet', 2)), 'fleet', 1, 10)
        destinations = _example_destinations(graph, start, end, demand)

    terrain_model = req.get('terrain_model', True)
    if type(terrain_model) is not bool:
        raise ValueError('terrain_model must be a boolean')
    vehicle = req.get('vehicle', 'truck')
    strategy = req.get('strategy', 'nearest')
    if not isinstance(vehicle, str) or vehicle not in VEHICLES or strategy not in ('nearest', 'priority'):
        raise ValueError('Unknown vehicle/strategy')
    pack_weight_kg = req.get('pack_weight_kg', PACK_WEIGHT_KG)
    if (isinstance(pack_weight_kg, bool) or not isinstance(pack_weight_kg, (int, float))
            or not math.isfinite(pack_weight_kg)
            or not MIN_PACK_WEIGHT_KG <= pack_weight_kg <= MAX_PACK_WEIGHT_KG):
        raise ValueError(f'pack_weight_kg must be a number from {MIN_PACK_WEIGHT_KG} to {MAX_PACK_WEIGHT_KG}')
    max_payload_kg = req.get('max_payload_kg', VEHICLES[vehicle]['max_payload_kg'])
    if (isinstance(max_payload_kg, bool) or not isinstance(max_payload_kg, (int, float))
            or not math.isfinite(max_payload_kg) or not 0.1 <= max_payload_kg <= 100000):
        raise ValueError('max_payload_kg must be a number from 0.1 to 100000')

    return run_dispatch(graph, start, blocked, stock, fleet_count, destinations, demand,
                        vehicle, strategy, include_playback, scenario,
                        capacity=CAPACITY[vehicle], speed=SPEED[vehicle], terrain_model=terrain_model,
                        pack_weight_kg=pack_weight_kg, max_payload_kg=max_payload_kg)


def run_dispatch(graph, start, blocked, stock, fleet_count, destinations, demand,
                 vehicle, strategy, include_playback, scenario, *, capacity, speed,
                 pack_service=None, facility_source='synthetic', terrain_model=True,
                 pack_weight_kg=PACK_WEIGHT_KG, max_payload_kg=None):
    """Dispatch validated inputs. A site without a graph node remains unmet.

    `speed` is the flat-ground cruising speed. With terrain_model on (and a terrain grid
    loaded) travel time and fuel follow the grade along each route, per direction.
    """
    destinations = [site.copy() for site in destinations]
    routes = {}
    legs = {}
    terrain_on = bool(terrain_model) and graph.terrain is not None
    max_payload_kg = VEHICLES[vehicle]['max_payload_kg'] if max_payload_kg is None else max_payload_kg
    if (isinstance(max_payload_kg, bool) or not isinstance(max_payload_kg, (int, float))
            or not math.isfinite(max_payload_kg) or max_payload_kg <= 0):
        raise ValueError('max_payload_kg must be a positive finite number')
    capacity_kg = max_payload_kg
    max_packs_by_weight = math.floor(max_payload_kg / pack_weight_kg + 1e-12)
    max_trip_packs = min(capacity, max_packs_by_weight)
    if max_trip_packs < 1:
        raise ValueError(
            f"{VEHICLES[vehicle]['label']} cannot carry one relief pack: "
            f"the {pack_weight_kg:g} kg pack exceeds its {max_payload_kg:g} kg maximum payload."
        )
    for destination in destinations:
        node = destination['node']
        route = (graph.shortest(start, node, blocked, vehicle, terrain_on)
                 if start is not None and node is not None else None)
        destination.update(delivered=0, reachable=route is not None,
                           distance_m=route['distance_m'] if route is not None else None)
        if route is not None:
            rated_load_kg = min(capacity * pack_weight_kg, capacity_kg)
            leg = (graph.terrain.leg(graph, route['nodes'], vehicle, speed, rated_load_kg, capacity_kg)
                   if terrain_on else flat_leg(graph.path_distance(route['nodes']), speed, vehicle,
                                               rated_load_kg, capacity_kg))
            legs[destination['id']] = leg
            destination.update(
                travel_min=round(leg['out_min'], 2),
                average_speed_kph=round(leg['out_average_speed_kph'], 2),
                fuel_l=round(trip_fuel_breakdown_l(vehicle, capacity_kg, rated_load_kg, leg)['outbound_l'], 2))
            if destination['demand'] > max_trip_packs:
                limiting_factor = ('maximum payload and pack capacity' if max_packs_by_weight == capacity
                                   else 'maximum payload' if max_packs_by_weight < capacity else 'pack capacity')
                destination['dispatch_note'] = (
                    f"Requested {destination['demand']} packs exceeds the per-trip limit of "
                    f"{max_trip_packs} packs ({max_payload_kg:g} kg maximum payload); "
                    f"the delivery is split across trips because of the {limiting_factor}."
                )
        else:
            destination.update(travel_min=None, average_speed_kph=None, fuel_l=None)
        if include_playback and route is not None:
            # Closures are static and the graph is undirected. The outbound
            # path is also the modeled return path, in reverse traversal order.
            routes[destination['id']] = {**route, 'return_nodes': route['nodes'][::-1]}
            if terrain_on:
                routes[destination['id']].update(outbound_cumulative_min=leg['out_cumulative_min'],
                                                 return_cumulative_min=leg['return_cumulative_min'])

    # Events are ordered by simulation time; a vehicle can be dispatched again after returning.
    eventq = []
    events = []
    reserved = [0] * len(destinations)
    remaining_stock = stock
    for vehicle_id in range(fleet_count):
        heapq.heappush(eventq, (0.0, vehicle_id, 'ready', -1, 0, 0))
    deliveries = 0
    trip_count = 0
    last_arrival = 0.0
    last_delivery = 0.0

    fuel_by_vehicle = [0.0] * fleet_count

    def record(minute, vehicle_id, phase, destination, quantity, trip_id, **extra):
        events.append({
            'minute': minute, 'vehicle': vehicle_id + 1, 'type': phase, 'trip_id': trip_id,
            'destination': destination['name'], 'destination_id': destination['id'], 'quantity': quantity,
            **extra,
        })

    def outstanding(index):
        site = destinations[index]
        return site['demand'] - site['delivered'] - reserved[index]

    if pack_service is not None:
        for site in destinations:
            if site['demand']:
                events.append({'minute': 0.0, 'vehicle': None, 'type': 'REQUEST', 'trip_id': None,
                               'destination': site['name'], 'destination_id': site['id'],
                               'quantity': site['demand']})

    distance_driven = 0.0
    trip_fuel = {}
    trip_legs = {}
    trip_loads = {}
    trip_destinations = {}
    while eventq:
        tm, vehicle_id, kind, destination_index, load, trip_id = heapq.heappop(eventq)
        if kind == 'ready':
            if trip_id:
                dest = destinations[destination_index]
                breakdown = trip_fuel[trip_id]
                record(tm, vehicle_id, 'RETURN_ARRIVE', dest, load, trip_id,
                       fuel_l=round(breakdown['outbound_l'] + breakdown['return_l'], 4),
                       return_fuel_l=round(breakdown['return_l'], 4), cargo_weight_kg=0.0,
                       payload_utilization_pct=0.0)
                record(tm, vehicle_id, 'AVAILABLE', dest, load, trip_id)
            possible = [i for i, site in enumerate(destinations)
                        if site['reachable'] and outstanding(i) > 0]
            if not possible or remaining_stock <= 0:
                continue
            if strategy == 'nearest':
                choice = min(possible, key=lambda i: (legs[destinations[i]['id']]['out_min'], i))
            else:
                choice = max(possible, key=lambda i: (outstanding(i), -i))
            dest = destinations[choice]
            load = min(max_trip_packs, remaining_stock, outstanding(choice))
            reserved[choice] += load
            remaining_stock -= load
            trip_count += 1
            route_nodes = (routes[dest['id']]['nodes'] if include_playback else
                           graph.shortest(start, dest['node'], blocked, vehicle, terrain_on)['nodes'])
            load_kg = load * pack_weight_kg
            trip_leg = (graph.terrain.leg(graph, route_nodes, vehicle, speed, load_kg, capacity_kg)
                        if terrain_on else flat_leg(graph.path_distance(route_nodes), speed, vehicle,
                                                    load_kg, capacity_kg))
            trip_legs[trip_count] = trip_leg
            trip_loads[trip_count] = load
            trip_destinations[trip_count] = dest['id']
            travel = trip_leg['out_min']
            trip_fuel[trip_count] = trip_fuel_breakdown_l(vehicle, capacity_kg, load_kg, trip_leg)
            round_trip_fuel = trip_fuel[trip_count]['outbound_l'] + trip_fuel[trip_count]['return_l']
            fuel_by_vehicle[vehicle_id] += round_trip_fuel
            distance_driven += 2 * dest['distance_m']
            departure = tm + (load * pack_service[0] if pack_service is not None else 4.0)
            record(tm, vehicle_id, 'LOAD', dest, load, trip_count,
                   cargo_weight_kg=round(load_kg, 2))
            record(departure, vehicle_id, 'LOAD_COMPLETE', dest, load, trip_count,
                   cargo_weight_kg=round(load_kg, 2))
            record(departure, vehicle_id, 'DEPART', dest, load, trip_count,
                   outbound_fuel_l=round(trip_fuel[trip_count]['outbound_l'], 4),
                   travel_min=round(trip_leg['out_min'], 3),
                   average_speed_kph=round(trip_leg['out_average_speed_kph'], 2),
                   cargo_weight_kg=round(load_kg, 2),
                   load_fraction=round(load_kg / capacity_kg, 3) if capacity_kg else 0,
                   payload_utilization_pct=round(load_kg / capacity_kg * 100, 2) if capacity_kg else 0,
                   outbound_cumulative_min=trip_leg.get('out_cumulative_min'))
            heapq.heappush(eventq, (departure + travel, vehicle_id, 'arrival', choice, load, trip_count))
        elif kind == 'arrival':
            dest = destinations[destination_index]
            last_arrival = tm
            record(tm, vehicle_id, 'ARRIVE', dest, load, trip_id)
            unload_minutes = load * pack_service[1] if pack_service is not None else 3.0
            heapq.heappush(eventq, (tm + unload_minutes, vehicle_id, 'unloaded', destination_index, load, trip_id))
        elif kind == 'unloaded':
            dest = destinations[destination_index]
            trip_leg = trip_legs[trip_id]
            travel = trip_leg['return_min']
            reserved[destination_index] -= load
            dest['delivered'] += load
            deliveries += load
            last_delivery = tm
            record(tm, vehicle_id, 'DELIVER', dest, load, trip_id,
                   cargo_weight_kg=round(load * pack_weight_kg, 2))
            record(tm, vehicle_id, 'RETURN_DEPART', dest, load, trip_id,
                   return_fuel_l=round(trip_fuel[trip_id]['return_l'], 4),
                   travel_min=round(trip_leg['return_min'], 3),
                   average_speed_kph=round(trip_leg['return_average_speed_kph'], 2),
                   cargo_weight_kg=0.0, load_fraction=0.0,
                   payload_utilization_pct=0.0,
                   return_cumulative_min=trip_leg.get('return_cumulative_min'))
            heapq.heappush(eventq, (tm + travel, vehicle_id, 'ready', destination_index, load, trip_id))
        if trip_count > 2000:
            raise ValueError('Scenario too large; reduce demand')
    # Stable sort preserves phase order for exact ties on the same vehicle.
    events.sort(key=lambda event: (event['minute'], event['vehicle'] or 0))
    legacy_types = {'LOAD': 'LOAD', 'DEPART': 'DEPART', 'ARRIVE': 'ARRIVE_AND_DELIVER'}
    legacy_events = []
    for event in events:
        if event['type'] in legacy_types:
            legacy = {key: value for key, value in event.items() if key != 'trip_id'}
            legacy.update(minute=round(event['minute'], 2), type=legacy_types[event['type']])
            legacy_events.append(legacy)
    for destination in destinations:
        destination['unmet'] = destination['demand'] - destination['delivered']

    site_by_id = {site['id']: site for site in destinations}
    trip_metrics = []
    for trip_id, packs in sorted(trip_loads.items()):
        leg = trip_legs[trip_id]
        distance_m = site_by_id[trip_destinations[trip_id]]['distance_m']
        fuel = trip_fuel[trip_id]
        trip_metrics.append({
            'trip_id': trip_id,
            'destination_id': trip_destinations[trip_id],
            'vehicle': vehicle,
            'vehicle_label': VEHICLES[vehicle]['label'],
            'packs': packs,
            'cargo_weight_kg': round(packs * pack_weight_kg, 2),
            'max_payload_kg': round(capacity_kg, 2),
            'payload_utilization_pct': round(packs * pack_weight_kg / capacity_kg * 100, 2),
            'capacity_packs': capacity,
            'max_packs_per_trip': max_trip_packs,
            'capacity_kg': round(capacity_kg, 2),
            'load_fraction': round(packs * pack_weight_kg / capacity_kg, 3) if capacity_kg else 0,
            'distance_m': distance_m,
            'outbound_average_speed_kph': round(leg['out_average_speed_kph'], 2),
            'return_average_speed_kph': round(leg['return_average_speed_kph'], 2),
            'outbound_travel_min': round(leg['out_min'], 3),
            'return_travel_min': round(leg['return_min'], 3),
            'outbound_fuel_l': round(fuel['outbound_l'], 2),
            'return_fuel_l': round(fuel['return_l'], 2),
            'total_fuel_l': round(fuel['outbound_l'], 2) + round(fuel['return_l'], 2),
            'ascent_m': round(leg['ascent_m'], 1),
            'descent_m': round(leg['descent_m'], 1),
            'max_grade_pct': round(leg['max_grade'] * 100, 1),
        })
    outbound_minutes = sum(trip['outbound_travel_min'] for trip in trip_metrics)
    return_minutes = sum(trip['return_travel_min'] for trip in trip_metrics)
    total_trip_distance_m = sum(trip['distance_m'] for trip in trip_metrics)
    outbound_fuel_l = sum(trip['outbound_fuel_l'] for trip in trip_metrics)
    return_fuel_l = sum(trip['return_fuel_l'] for trip in trip_metrics)
    outbound_fuel_total_l = round(outbound_fuel_l, 2)
    return_fuel_total_l = round(return_fuel_l, 2)
    total_fuel_l = outbound_fuel_total_l + return_fuel_total_l

    result = {
        **scenario,
        'scenario_mode': 'fixed' if scenario else 'example',
        'facility_source': facility_source, 'graph_sha256': graph.source_sha256,
        'start': start, 'blocked': sorted(blocked),
        'road_features': graph.features, 'graph_vertices': len(graph.nodes), 'graph_links': len(graph.edges),
        'blocked_links': len(blocked), 'strategy': strategy, 'vehicle': vehicle, 'fleet': fleet_count,
        'pack_weight_kg': pack_weight_kg,
        'vehicle_label': VEHICLES[vehicle]['label'],
        'vehicle_profile': {
            **VEHICLES[vehicle], 'capacity_packs': capacity,
            'pack_weight_kg': pack_weight_kg, 'max_payload_kg': round(capacity_kg, 2),
            'max_packs_per_trip': max_trip_packs,
            'fuel_l_per_100km': FUEL_L_PER_100KM[vehicle],
            'terrain_sensitivity': TERRAIN_SENSITIVITY[vehicle],
        },
        'stock': stock, 'demand': demand, 'delivered': deliveries, 'unmet': demand - deliveries,
        'unreachable_demand': sum(site['demand'] for site in destinations if not site['reachable']),
        'unused_stock': remaining_stock, 'trips': trip_count, 'makespan_min': round(last_arrival, 2),
        'delivery_completed_min': round(last_delivery, 2),
        'fuel_used_l': total_fuel_l,
        'fuel_consumed_l': total_fuel_l,
        'fuel_by_vehicle_l': [round(v, 2) for v in fuel_by_vehicle],
        'trip_metrics': trip_metrics,
        'total_packs_carried': sum(trip['packs'] for trip in trip_metrics),
        'total_cargo_weight_kg': round(sum(trip['cargo_weight_kg'] for trip in trip_metrics), 2),
        'outbound_average_speed_kph': round(total_trip_distance_m / 1000 / outbound_minutes * 60, 2)
        if outbound_minutes else None,
        'return_average_speed_kph': round(total_trip_distance_m / 1000 / return_minutes * 60, 2)
        if return_minutes else None,
        'outbound_travel_min': round(outbound_minutes, 2),
        'return_travel_min': round(return_minutes, 2),
        'outbound_fuel_l': outbound_fuel_total_l,
        'return_fuel_l': return_fuel_total_l,
        'total_delivery_time_min': round(last_delivery, 2),
        'fuel_l_per_pack_delivered': round(total_fuel_l / deliveries, 4) if deliveries else None,
        'terrain_model': _terrain_summary(graph, terrain_on, terrain_model),
        'route_profiles': {
            site['id']: _route_profile(legs[site['id']], site['distance_m'])
            for site in destinations if site['id'] in legs},
        'destinations': destinations, 'events': legacy_events[:500], 'event_count': len(legacy_events),
        'assumptions': ('Warehouse, receiving points, demand, loading/unloading times, fleet size, '
                        'travel speeds, fuel rates, payload limits and supplies are illustrative assumptions '
                        'and configurable. No LGU records were used.'),
    }
    if pack_service is not None:
        result.update(distance_driven_m=round(distance_driven, 2),
                      assumptions='2022 candidate locations, 2021 affected-family counts and illustrative logistics '
                                  '(speeds, fuel rates and service times).')
    if include_playback:
        result['playback'] = {
            'version': 1,
            'duration_min': events[-1]['minute'] if events else 0.0,
            'vehicles': [{'id': i + 1, 'type': vehicle, 'start_node': start}
                         for i in range(fleet_count) if start is not None],
            'routes': routes,
            'events': events,
        }
    return result


def _terrain_summary(graph, enabled, requested):
    if enabled:
        return {'enabled': True, 'grade_window_m': GRADE_WINDOW_M, 'terrain_sha256': graph.terrain.sha256,
                'source': graph.terrain.source,
                'note': 'Per-vehicle terrain sensitivity, road class and actual cargo load affect outbound speed and fuel; return load is empty.'}
    reason = 'Disabled by request' if not requested else 'Terrain grid unavailable; flat-ground speed used'
    return {'enabled': False, 'reason': reason}


def _route_profile(leg, distance_m):
    km = distance_m / 1000
    return {
        'out_min': round(leg['out_min'], 2), 'return_min': round(leg['return_min'], 2),
        'avg_out_kph': round(km / leg['out_min'] * 60, 2) if leg['out_min'] else None,
        'avg_return_kph': round(km / leg['return_min'] * 60, 2) if leg['return_min'] else None,
        'ascent_m': round(leg['ascent_m'], 1), 'descent_m': round(leg['descent_m'], 1),
        'max_grade_pct': round(leg['max_grade'] * 100, 1),
    }
