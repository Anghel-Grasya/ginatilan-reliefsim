"""GIS road graph and deterministic discrete-event relief logistics engine.
Real road geometry; illustrative demand, vehicles, sites and travel speeds.
Requires Python standard library only.
"""
import hashlib
import json, math, heapq, pathlib
from collections import defaultdict

from gis import validate_selection
from terrain import fuel_litres, load_terrain
from vehicle_data import FUEL_L_PER_100KM, TANK_LITRES, VEHICLES

ROOT=pathlib.Path(__file__).resolve().parent
SPEED={key: profile['speed'] for key, profile in VEHICLES.items()}
CAPACITY={key: profile['capacity'] for key, profile in VEHICLES.items()}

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
    def shortest(self,start,end,blocked=frozenset(),*,include_edges=False):
        if start<0 or start>=len(self.nodes) or end<0 or end>=len(self.nodes):raise ValueError('Invalid map point')
        dist={start:0.0};prev={};h=[(0.0,start)]
        while h:
            cost,u=heapq.heappop(h)
            if cost>dist.get(u,math.inf):continue
            if u==end:
                path=[end]
                edges=[]
                while path[-1]!=start:
                    node, edge = prev[path[-1]]
                    path.append(node)
                    if include_edges:
                        edges.append(edge)
                route = {'distance_m':round(cost,2),'nodes':path[::-1]}
                if include_edges:
                    route['edges'] = edges[::-1]
                return route
            for eid in self.adj[u]:
                if eid in blocked:continue
                a,b,m,_=self.edges[eid];v=b if u==a else a
                if cost+m<dist.get(v,math.inf):
                    dist[v]=cost+m;prev[v]=(u,eid);heapq.heappush(h,(dist[v],v))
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


def _custom_vehicle_profile(vehicle, request):
    if not vehicle.startswith('custom_') or not isinstance(request.get('vehicle_profile'), dict):
        raise ValueError('Custom vehicles require vehicle_profile')
    profile = request['vehicle_profile']
    category = profile.get('category')
    if category not in ('truck', 'car', 'motorcycle') or vehicle != f'custom_{category}':
        raise ValueError('Custom vehicle category must match its vehicle ID')
    label = _label(profile.get('label'), 'vehicle_profile.label')
    capacity = _integer(profile.get('capacity_packs'), 'vehicle_profile.capacity_packs', 1, 100000)
    speed = profile.get('base_speed_kph')
    fuel = profile.get('fuel_l_per_100km')
    tank = profile.get('tank_litres', 160 if category == 'truck' else 50 if category == 'car' else 12)
    if (not isinstance(speed, (int, float)) or isinstance(speed, bool) or not 1 <= speed <= 150
            or not isinstance(fuel, (int, float)) or isinstance(fuel, bool) or not .1 <= fuel <= 100
            or not isinstance(tank, (int, float)) or isinstance(tank, bool) or not 1 <= tank <= 1000):
        raise ValueError('Custom vehicle speed, fuel and tank values are out of range')
    return {
        'label': label, 'capacity': capacity, 'speed': float(speed),
        'fuel': float(fuel), 'tank': float(tank), 'category': category,
    }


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
    terrain_model = req.get('terrain_model', False)
    if type(terrain_model) is not bool:
        raise ValueError('terrain_model must be a boolean')
    pack_kg = req.get('pack_kg', 10)
    if not isinstance(pack_kg, (int, float)) or isinstance(pack_kg, bool) or not 0.1 <= pack_kg <= 100:
        raise ValueError('pack_kg must be from 0.1 to 100 kg')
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

    vehicle = req.get('vehicle', 'truck')
    strategy = req.get('strategy', 'nearest')
    if not isinstance(vehicle, str) or strategy not in ('nearest', 'priority'):
        raise ValueError('Unknown vehicle/strategy')
    custom_profile = None
    if vehicle.startswith('custom_'):
        custom_profile = _custom_vehicle_profile(vehicle, req)
        capacity, speed = custom_profile['capacity'], custom_profile['speed']
    elif vehicle in SPEED:
        capacity, speed = CAPACITY[vehicle], SPEED[vehicle]
    else:
        raise ValueError('Unknown vehicle/strategy')

    return run_dispatch(graph, start, blocked, stock, fleet_count, destinations, demand,
                        vehicle, strategy, include_playback, scenario,
                        capacity=capacity, speed=speed, terrain_model=terrain_model,
                        pack_kg=pack_kg, vehicle_profile=custom_profile)


def run_dispatch(graph, start, blocked, stock, fleet_count, destinations, demand,
                 vehicle, strategy, include_playback, scenario, *, capacity, speed,
                 pack_service=None, facility_source='synthetic', terrain_model=False, pack_kg=10,
                 vehicle_profile=None):
    """Dispatch validated inputs. A site without a graph node remains unmet."""
    destinations = [site.copy() for site in destinations]
    if vehicle_profile is None:
        category = ('truck' if vehicle in ('truck', 'elf_van', 'elf_dropside', 'l300', 'six_wheeler')
                    else 'motorcycle' if vehicle == 'motorcycle' else 'car')
        vehicle_profile = {
            'label': VEHICLES[vehicle]['label'], 'capacity': capacity, 'speed': speed,
            'fuel': FUEL_L_PER_100KM[vehicle], 'tank': TANK_LITRES[vehicle], 'category': category,
        }
    routes = {}
    profiles = {}
    terrain_routes = {}
    terrain = load_terrain() if terrain_model else None
    for destination in destinations:
        node = destination['node']
        route = graph.shortest(start, node, blocked, include_edges=terrain_model) if (
            start is not None and node is not None) else None
        destination.update(delivered=0, reachable=route is not None,
                           distance_m=route['distance_m'] if route is not None else None)
        if terrain is not None and route is not None:
            # Preview at rated capacity; actual dispatches recalculate the
            # profile with their individual load.
            profile = terrain.profile(graph, route, vehicle, speed, capacity, capacity, pack_kg,
                                      vehicle_category=vehicle_profile['category'])
            terrain_routes[destination['id']] = route
            profiles[destination['id']] = profile
            destination['outbound_travel_min'] = profile['outbound_cumulative_min'][-1]
            destination['return_travel_min'] = profile['return_cumulative_min'][-1]
            route = {key: route[key] for key in ('distance_m', 'nodes')}
            route.update(outbound_cumulative_min=profile['outbound_cumulative_min'],
                         return_cumulative_min=profile['return_cumulative_min'])
        if include_playback and route is not None:
            # Closures are static and the graph is undirected. The outbound
            # path is also the modeled return path, in reverse traversal order.
            routes[destination['id']] = {**route, 'return_nodes': route['nodes'][::-1]}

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

    def record(minute, vehicle_id, phase, destination, quantity, trip_id):
        events.append({
            'minute': minute, 'vehicle': vehicle_id + 1, 'type': phase, 'trip_id': trip_id,
            'destination': destination['name'], 'destination_id': destination['id'], 'quantity': quantity,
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
    outbound_fuel = return_fuel = driving_min = modeled_km = 0.0
    trip_stats = []
    vehicle_stats = [{
        'id': i + 1,
        'type': vehicle,
        'label': vehicle_profile['label'],
        'capacity_packs': capacity,
        'tank_litres': vehicle_profile['tank'],
        'fuel_used_l': 0.0,
        'remaining_fuel_l': vehicle_profile['tank'],
        'fuel_feasible': True,
        'distance_km': 0.0,
        'driving_min': 0.0,
        'outbound_fuel_l': 0.0,
        'return_fuel_l': 0.0,
        'trips': 0,
    } for i in range(fleet_count)]
    while eventq:
        tm, vehicle_id, kind, destination_index, load, trip_id = heapq.heappop(eventq)
        if kind == 'ready':
            if trip_id:
                dest = destinations[destination_index]
                record(tm, vehicle_id, 'RETURN_ARRIVE', dest, 0, trip_id)
                record(tm, vehicle_id, 'AVAILABLE', dest, 0, trip_id)
            possible = [i for i, site in enumerate(destinations)
                        if site['reachable'] and outstanding(i) > 0]
            if not possible or remaining_stock <= 0:
                continue
            if strategy == 'nearest':
                choice = min(possible, key=lambda i: (destinations[i]['distance_m'], i))
            else:
                choice = max(possible, key=lambda i: (outstanding(i), -i))
            dest = destinations[choice]
            load = min(capacity, remaining_stock, outstanding(choice))
            reserved[choice] += load
            remaining_stock -= load
            trip_count += 1
            travel = dest['distance_m'] / 1000 / speed * 60
            if terrain_model:
                profile = terrain.profile(graph, terrain_routes[dest['id']], vehicle, speed,
                                          packs=load, capacity=capacity, pack_kg=pack_kg,
                                          vehicle_category=vehicle_profile['category'])
                travel = profile['outbound_cumulative_min'][-1]
                out, back = fuel_litres(vehicle, capacity, load, profile, pack_kg,
                                        fuel_rate=vehicle_profile['fuel'],
                                        vehicle_category=vehicle_profile['category'])
                outbound_fuel += out
                return_fuel += back
                driving_min += travel + profile['return_cumulative_min'][-1]
                modeled_km += 2 * profile['distance_km']
                stats = vehicle_stats[vehicle_id]
                stats['trips'] += 1
                stats['outbound_fuel_l'] += out
                stats['return_fuel_l'] += back
                stats['fuel_used_l'] += out + back
                stats['remaining_fuel_l'] = max(0.0, stats['tank_litres'] - stats['fuel_used_l'])
                stats['fuel_feasible'] = stats['fuel_used_l'] <= stats['tank_litres']
                stats['distance_km'] += 2 * profile['distance_km']
                stats['driving_min'] += travel + profile['return_cumulative_min'][-1]
                trip_stats.append({
                    'vehicle': vehicle_id + 1,
                    'trip_id': trip_count,
                    'outbound_fuel_l': round(out, 4),
                    'return_fuel_l': round(back, 4),
                    'cargo_kg': round(profile['cargo_kg'], 4),
                    'average_speed_kph': round(profile['distance_km'] * 120 /
                                               (travel + profile['return_cumulative_min'][-1]), 2)
                    if travel + profile['return_cumulative_min'][-1] else None,
                })
            distance_driven += 2 * dest['distance_m']
            departure = tm + (load * pack_service[0] if pack_service is not None else 4.0)
            record(tm, vehicle_id, 'LOAD', dest, load, trip_count)
            record(departure, vehicle_id, 'LOAD_COMPLETE', dest, load, trip_count)
            record(departure, vehicle_id, 'DEPART', dest, load, trip_count)
            heapq.heappush(eventq, (departure + travel, vehicle_id, 'arrival', choice, load, trip_count))
        elif kind == 'arrival':
            dest = destinations[destination_index]
            last_arrival = tm
            record(tm, vehicle_id, 'ARRIVE', dest, load, trip_id)
            unload_minutes = load * pack_service[1] if pack_service is not None else 3.0
            heapq.heappush(eventq, (tm + unload_minutes, vehicle_id, 'unloaded', destination_index, load, trip_id))
        elif kind == 'unloaded':
            dest = destinations[destination_index]
            travel = (profiles[dest['id']]['return_cumulative_min'][-1] if terrain_model
                      else dest['distance_m'] / 1000 / speed * 60)
            reserved[destination_index] -= load
            dest['delivered'] += load
            deliveries += load
            last_delivery = tm
            record(tm, vehicle_id, 'DELIVER', dest, load, trip_id)
            record(tm, vehicle_id, 'RETURN_DEPART', dest, 0, trip_id)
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

    result = {
        **scenario,
        'scenario_mode': 'fixed' if scenario else 'example',
        'facility_source': facility_source, 'graph_sha256': graph.source_sha256,
        'start': start, 'blocked': sorted(blocked),
        'road_features': graph.features, 'graph_vertices': len(graph.nodes), 'graph_links': len(graph.edges),
        'blocked_links': len(blocked), 'strategy': strategy, 'vehicle': vehicle, 'fleet': fleet_count,
        'stock': stock, 'demand': demand, 'delivered': deliveries, 'unmet': demand - deliveries,
        'unreachable_demand': sum(site['demand'] for site in destinations if not site['reachable']),
        'unused_stock': remaining_stock, 'trips': trip_count, 'makespan_min': round(last_arrival, 2),
        'delivery_completed_min': round(last_delivery, 2),
        'destinations': destinations, 'events': legacy_events[:500], 'event_count': len(legacy_events),
        'assumptions': ('Warehouse, receiving points, demand, loading/unloading times, fleet size, '
                        'travel speeds and supplies are illustrative. No LGU records were used.'),
    }
    result['vehicle_profiles'] = {
        key: {'label': profile['label'], 'capacity_packs': profile['capacity'],
              'base_speed_kph': profile['speed'], 'fuel_l_per_100km': FUEL_L_PER_100KM[key]}
        for key, profile in VEHICLES.items()
    }
    if vehicle.startswith('custom_'):
        result['vehicle_profiles'][vehicle] = {
            'label': vehicle_profile['label'], 'capacity_packs': vehicle_profile['capacity'],
            'base_speed_kph': vehicle_profile['speed'], 'fuel_l_per_100km': vehicle_profile['fuel'],
        }
    result['pack_kg'] = pack_kg
    result['trip_stats'] = trip_stats
    result['vehicles'] = [{
        **stats,
        'fuel_used_l': round(stats['fuel_used_l'], 4),
        'remaining_fuel_l': round(stats['remaining_fuel_l'], 4),
        'distance_km': round(stats['distance_km'], 4),
        'driving_min': round(stats['driving_min'], 4),
        'outbound_fuel_l': round(stats['outbound_fuel_l'], 4),
        'return_fuel_l': round(stats['return_fuel_l'], 4),
        'fuel_feasible': stats['fuel_feasible'],
        'average_speed_kph': round(stats['distance_km'] * 60 / stats['driving_min'], 2)
        if stats['driving_min'] else None,
    } for stats in vehicle_stats]
    if pack_service is not None:
        result.update(distance_driven_m=round(distance_driven, 2),
                      assumptions='2022 candidate locations, 2021 affected-family counts and illustrative logistics.')
    if terrain_model:
        result['travel'] = {
            'model': 'terrain-v1', 'terrain_sha256': terrain.sha256,
            'distance_km': modeled_km, 'driving_min': driving_min,
            'average_speed_kph': modeled_km * 60 / driving_min if driving_min else None,
            'outbound_fuel_l': outbound_fuel, 'return_fuel_l': return_fuel,
            'fuel_l': outbound_fuel + return_fuel,
            'fuel_feasible': all(stats['fuel_feasible'] for stats in vehicle_stats),
        }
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
