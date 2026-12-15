"""Terrain-aware travel time and fuel use for the dispatch engine.

Elevation comes from the bundled terrain grid (assets/gis/terrain.json), sampled
with the same triangle interpolation as web/terrain.mjs. Everything here is
deterministic and stdlib only.

Speed and fuel coefficients are ILLUSTRATIVE planning assumptions, not measured
vehicle data. Tune them in the tables below.
"""
import bisect
import hashlib
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent
TERRAIN_FILE = ROOT / 'assets' / 'gis' / 'terrain.json'

GRADE_WINDOW_M = 300.0
MAX_GRADE = 0.20

SPEED_FACTOR = {
    'truck': [(-0.20, 0.55), (-0.10, 0.80), (-0.04, 1.05), (0.0, 1.0),
              (0.04, 0.80), (0.08, 0.55), (0.12, 0.40), (0.20, 0.25)],
    'car': [(-0.20, 0.60), (-0.10, 0.85), (-0.04, 1.05), (0.0, 1.0),
            (0.04, 0.90), (0.08, 0.72), (0.12, 0.58), (0.20, 0.40)],
    'motorcycle': [(-0.20, 0.60), (-0.10, 0.85), (-0.04, 1.05), (0.0, 1.0),
                   (0.04, 0.92), (0.08, 0.80), (0.12, 0.68), (0.20, 0.50)],
}

HEAVY_VEHICLES = {'truck', 'elf_van', 'elf_dropside', 'six_wheeler'}
FUEL_L_PER_100KM = {
    'truck': 28.0, 'elf_van': 15.0, 'l300': 10.5, 'elf_dropside': 16.0,
    'six_wheeler': 23.0, 'hilux': 9.5, 'innova': 8.5, 'vios': 7.5,
    'car': 9.0, 'motorcycle': 3.0,
}
# Illustrative per-vehicle response to grade and lower-than-base travel speeds.
TERRAIN_SENSITIVITY = {
    'truck': 1.15, 'elf_van': 1.08, 'l300': 0.96, 'elf_dropside': 1.12,
    'six_wheeler': 1.24, 'hilux': 0.91, 'innova': 0.82, 'vios': 0.76,
    'car': 0.84, 'motorcycle': 1.05,
}
SPEED_FUEL_SENSITIVITY = {
    'truck': 0.36, 'elf_van': 0.34, 'l300': 0.30, 'elf_dropside': 0.35,
    'six_wheeler': 0.40, 'hilux': 0.29, 'innova': 0.26, 'vios': 0.24,
    'car': 0.27, 'motorcycle': 0.20,
}
FULL_LOAD_SPEED_RATIO = {
    'truck': 1.00, 'elf_van': 0.92, 'l300': 0.95, 'elf_dropside': 0.92,
    'six_wheeler': 0.88, 'hilux': 0.96, 'innova': 0.97, 'vios': 0.98,
    'car': 0.97, 'motorcycle': 0.98,
}
EMPTY_FUEL_RATIO = {
    'truck': 0.70, 'elf_van': 0.70, 'l300': 0.90, 'elf_dropside': 0.70,
    'six_wheeler': 0.70, 'hilux': 0.90, 'innova': 0.90, 'vios': 0.90,
    'car': 0.90, 'motorcycle': 0.90,
}
UPHILL_FUEL_SLOPE = {
    'truck': 7.0, 'elf_van': 7.0, 'l300': 5.0, 'elf_dropside': 7.0,
    'six_wheeler': 7.0, 'hilux': 5.0, 'innova': 5.0, 'vios': 5.0,
    'car': 5.0, 'motorcycle': 4.0,
}
DOWNHILL_FUEL_SLOPE = 2.5
DOWNHILL_FUEL_FLOOR = 0.55


def speed_factor(vehicle, grade):
    table = SPEED_FACTOR.get(vehicle)
    if table is None:
        table = SPEED_FACTOR['truck' if vehicle in HEAVY_VEHICLES else 'car']
    grade = max(-MAX_GRADE, min(MAX_GRADE, grade))
    if grade <= table[0][0]:
        factor = table[0][1]
    else:
        factor = table[-1][1]
        for (g0, f0), (g1, f1) in zip(table, table[1:]):
            if grade <= g1:
                factor = f0 + (f1 - f0) * (grade - g0) / (g1 - g0)
                break
    sensitivity = TERRAIN_SENSITIVITY.get(
        vehicle, TERRAIN_SENSITIVITY['truck' if vehicle in HEAVY_VEHICLES else 'car'])
    return max(0.05, 1.0 + (factor - 1.0) * sensitivity)


def road_speed_factor(highway):
    if highway in {'track', 'path', 'footway', 'bridleway'}:
        return 0.72
    if highway in {'unclassified', 'residential', 'service', 'tertiary'}:
        return 0.86
    if highway in {'secondary', 'primary', 'trunk'}:
        return 1.0
    return 0.9


def road_fuel_factor(highway):
    speed_factor = road_speed_factor(highway)
    return 1.18 if speed_factor < 0.8 else 1.08 if speed_factor < 0.9 else 1.0


def fuel_grade_factor(vehicle, grade):
    grade = max(-MAX_GRADE, min(MAX_GRADE, grade))
    if grade >= 0:
        return 1.0 + UPHILL_FUEL_SLOPE[vehicle] * grade
    return max(DOWNHILL_FUEL_FLOOR, 1.0 + DOWNHILL_FUEL_SLOPE * grade)


def load_fraction_factor(vehicle, load, capacity):
    fill = 0.0 if capacity <= 0 else max(0.0, min(1.0, load / capacity))
    empty = EMPTY_FUEL_RATIO[vehicle]
    return empty + (1.0 - empty) * fill


def load_speed_factor(vehicle, load, capacity):
    """Speed multiplier based on actual cargo mass and rated cargo mass."""
    fill = 0.0 if capacity <= 0 else max(0.0, min(1.0, load / capacity))
    return 1.0 - (1.0 - FULL_LOAD_SPEED_RATIO[vehicle]) * fill


def speed_fuel_factor(vehicle, base_speed_kph, actual_speed_kph):
    if actual_speed_kph <= 0:
        return 1.0
    return (base_speed_kph / actual_speed_kph) ** SPEED_FUEL_SENSITIVITY.get(vehicle, 0.3)


def trip_fuel_l(vehicle, capacity, load, leg):
    return sum(trip_fuel_breakdown_l(vehicle, capacity, load, leg).values())


def trip_fuel_breakdown_l(vehicle, capacity, load, leg):
    per_km = FUEL_L_PER_100KM[vehicle] / 100.0
    outbound = per_km * load_fraction_factor(vehicle, load, capacity) * leg['fuel_km_out']
    returning = per_km * load_fraction_factor(vehicle, 0, capacity) * leg['fuel_km_return']
    return {'outbound_l': outbound, 'return_l': returning}


def flat_leg(distance_m, speed_kph, vehicle=None, load=0, capacity=1):
    outbound_speed = speed_kph * (load_speed_factor(vehicle, load, capacity) if vehicle else 1.0)
    return_speed = speed_kph
    km = distance_m / 1000
    out_min = km / outbound_speed * 60 if outbound_speed else 0.0
    return_min = km / return_speed * 60 if return_speed else 0.0
    return {'out_min': out_min, 'return_min': return_min,
            'fuel_km_out': km * speed_fuel_factor(vehicle, speed_kph, outbound_speed)
            if vehicle else km,
            'fuel_km_return': km * speed_fuel_factor(vehicle, speed_kph, return_speed)
            if vehicle else km,
            'out_average_speed_kph': outbound_speed, 'return_average_speed_kph': return_speed,
            'ascent_m': 0.0, 'descent_m': 0.0, 'max_grade': 0.0}


class TerrainModel:
    def __init__(self, data, sha256=None):
        bounds = data['bounds']
        self.west, self.east = bounds['west'], bounds['east']
        self.south, self.north = bounds['south'], bounds['north']
        self.width, self.height = data['width'], data['height']
        self.heights = data['heights']
        if (not isinstance(self.width, int) or not isinstance(self.height, int)
                or self.width < 2 or self.height < 2
                or len(self.heights) != self.width * self.height
                or not self.west < self.east or not self.south < self.north):
            raise ValueError('Invalid terrain grid')
        self.sha256 = sha256
        self.source = data.get('attribution', 'bundled terrain grid')

    @classmethod
    def load(cls, path=None):
        file = pathlib.Path(path) if path else TERRAIN_FILE
        raw = file.read_bytes()
        return cls(json.loads(raw.decode('utf-8')), hashlib.sha256(raw).hexdigest())

    def elevation(self, lon, lat):
        if not (self.west <= lon <= self.east and self.south <= lat <= self.north):
            return None
        w, h = self.width, self.height
        x = (lon - self.west) / (self.east - self.west) * (w - 1)
        y = (self.north - lat) / (self.north - self.south) * (h - 1)
        ix, iy = min(w - 2, int(x)), min(h - 2, int(y))
        fx, fy = x - ix, y - iy
        z = self.heights
        nw, ne, sw, se = z[iy * w + ix], z[iy * w + ix + 1], z[(iy + 1) * w + ix], z[(iy + 1) * w + ix + 1]
        if fx + fy <= 1:
            return nw * (1 - fx - fy) + ne * fx + sw * fy
        return se * (fx + fy - 1) + ne * (1 - fy) + sw * (1 - fx)

    def node_elevations(self, nodes):
        return [self.elevation(n[0], n[1]) for n in nodes]

    def leg(self, graph, path, vehicle, speed_kph, load=0, capacity=1):
        heights = graph.node_elevations()
        z = [heights[n] if heights[n] is not None else 0.0 for n in path]
        s = [0.0]
        for a, b in zip(path, path[1:]):
            s.append(s[-1] + _link_length(graph, a, b))
        total = s[-1]
        if total <= 0 or len(path) < 2:
            return {**flat_leg(0.0, speed_kph, vehicle, load, capacity),
                    'out_cumulative_min': [0.0] * len(path),
                    'return_cumulative_min': [0.0] * len(path)}

        def z_at(distance):
            distance = max(0.0, min(total, distance))
            i = max(1, bisect.bisect_left(s, distance))
            span = s[i] - s[i - 1]
            t = 0.0 if span <= 0 else (distance - s[i - 1]) / span
            return z[i - 1] + (z[i] - z[i - 1]) * t

        loaded_speed = speed_kph * load_speed_factor(vehicle, load, capacity)
        out_min, out_fuel, ret_min, ret_fuel = [0.0], 0.0, [0.0], 0.0
        ascent = descent = max_grade = 0.0
        half = GRADE_WINDOW_M / 2
        return_steps = []
        for i in range(1, len(path)):
            length = s[i] - s[i - 1]
            mid = (s[i] + s[i - 1]) / 2
            lo, hi = max(0.0, mid - half), min(total, mid + half)
            grade = (z_at(hi) - z_at(lo)) / (hi - lo) if hi > lo else 0.0
            grade = max(-MAX_GRADE, min(MAX_GRADE, grade))
            km = length / 1000
            highway = _link_highway(graph, path[i - 1], path[i])
            actual_speed = loaded_speed * speed_factor(vehicle, grade) * road_speed_factor(highway)
            out_min.append(out_min[-1] + km / actual_speed * 60)
            out_fuel += (km * fuel_grade_factor(vehicle, grade) * road_fuel_factor(highway)
                         * speed_fuel_factor(vehicle, speed_kph, actual_speed))
            return_steps.append((km, -grade))
            ascent += max(0.0, grade) * length
            descent += max(0.0, -grade) * length
            max_grade = max(max_grade, abs(grade))
        for index, (km, grade) in reversed(list(enumerate(return_steps))):
            highway = _link_highway(graph, path[index], path[index + 1])
            actual_speed = speed_kph * speed_factor(vehicle, grade) * road_speed_factor(highway)
            ret_min.append(ret_min[-1] + km / actual_speed * 60)
            ret_fuel += (km * fuel_grade_factor(vehicle, grade) * road_fuel_factor(highway)
                         * speed_fuel_factor(vehicle, speed_kph, actual_speed))
        return {'out_min': out_min[-1], 'return_min': ret_min[-1],
                'out_average_speed_kph': (total / 1000 / out_min[-1] * 60) if out_min[-1] else 0.0,
                'return_average_speed_kph': (total / 1000 / ret_min[-1] * 60) if ret_min[-1] else 0.0,
                'fuel_km_out': out_fuel, 'fuel_km_return': ret_fuel,
                'ascent_m': ascent, 'descent_m': descent, 'max_grade': max_grade,
                'out_cumulative_min': [round(v, 4) for v in out_min],
                'return_cumulative_min': [round(v, 4) for v in ret_min]}


def _link_length(graph, a, b):
    edge = _link(graph, a, b)
    if edge is None:
        raise ValueError('Route contains nodes that are not joined by a graph link')
    return graph.edges[edge][2]


def _link_highway(graph, a, b):
    edge = _link(graph, a, b)
    if edge is None:
        raise ValueError('Route contains nodes that are not joined by a graph link')
    return graph.edges[edge][3]


def _link(graph, a, b):
    matching = [edge for edge in graph.adj[a] if set(graph.edges[edge][:2]) == {a, b}]
    return min(matching, key=lambda edge: graph.edges[edge][2]) if matching else None
