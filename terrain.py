"""Illustrative route travel and fuel calculations adapted from PR #15."""
from bisect import bisect_left
from functools import lru_cache
import hashlib
import json
import math
from pathlib import Path

from vehicle_data import FUEL_L_PER_100KM, VEHICLE_PROFILES

TERRAIN_FILE = Path(__file__).resolve().parent / 'assets' / 'gis' / 'terrain.json'
GRADE_WINDOW_M = 300.0
MAX_GRADE = 0.20
REFERENCE_PACK_KG = 10.0

# Grades are rises divided by horizontal runs, as fractions.
GRADE_POINTS = (-.20, -.10, -.04, 0, .04, .08, .12, .20)
SPEED_FACTORS = {
    'truck': (.55, .80, 1.05, 1, .80, .55, .40, .25),
    'car': (.60, .85, 1.05, 1, .90, .72, .58, .40),
    'motorcycle': (.60, .85, 1.05, 1, .92, .80, .68, .50),
}
# Full-load flat-road litres per 100 km, empty/full rate ratio, uphill multiplier slope.
CUSTOM_FUEL_FACTORS = {'custom_truck': (.70, 7), 'custom_car': (.90, 5),
                       'custom_motorcycle': (.90, 4)}
FUEL_ASSUMPTIONS = {
    key: (FUEL_L_PER_100KM[key],
          VEHICLE_PROFILES[key].get('empty_load_ratio', .70 if key in ('truck', 'elf_van', 'l300', 'elf_dropside', 'six_wheeler') else .90),
          7 if key in ('truck', 'elf_van', 'elf_dropside', 'six_wheeler') else 5)
    for key in FUEL_L_PER_100KM
}
ROAD_FACTORS = {
    **dict.fromkeys(('track', 'path', 'footway', 'bridleway'), (.72, 1.18)),
    **dict.fromkeys(('unclassified', 'residential', 'service', 'tertiary'), (.86, 1.08)),
    **dict.fromkeys(('secondary', 'primary', 'trunk'), (1.0, 1.0)),
}


def speed_factor(vehicle, grade):
    index = max(1, bisect_left(GRADE_POINTS, grade))
    low, high = GRADE_POINTS[index - 1:index + 1]
    first, last = SPEED_FACTORS[vehicle][index - 1:index + 1]
    return first + (last - first) * (grade - low) / (high - low)


def payload_fraction(packs, capacity, pack_kg=REFERENCE_PACK_KG, *, payload_kg=None):
    rated_kg = capacity * REFERENCE_PACK_KG if payload_kg is None else payload_kg
    if not rated_kg:
        return 0.0
    return min(1.0, max(0.0, packs * pack_kg / rated_kg))


def fuel_litres(vehicle, capacity, packs, route, pack_kg=REFERENCE_PACK_KG, *,
                fuel_rate=None, payload_kg=None):
    if vehicle in CUSTOM_FUEL_FACTORS:
        rate, empty_ratio = fuel_rate, CUSTOM_FUEL_FACTORS[vehicle][0]
    else:
        rate, empty_ratio, _ = FUEL_ASSUMPTIONS[vehicle]
    load_factor = empty_ratio + (1 - empty_ratio) * payload_fraction(
        packs, capacity, pack_kg, payload_kg=payload_kg)
    return (rate / 100 * load_factor * route['outbound_fuel_km'],
            rate / 100 * empty_ratio * route['return_fuel_km'])


class TerrainGrid:
    def __init__(self, data, sha256):
        bounds = data['bounds']
        self.west, self.east = bounds['west'], bounds['east']
        self.south, self.north = bounds['south'], bounds['north']
        self.width, self.height = data['width'], data['height']
        self.heights = data['heights']
        self.sha256 = sha256
        if (type(self.width) is not int or type(self.height) is not int
                or min(self.width, self.height) < 2
                or len(self.heights) != self.width * self.height
                or not all(map(math.isfinite, (self.west, self.east, self.south, self.north)))
                or not self.west < self.east or not self.south < self.north
                or not all(map(math.isfinite, self.heights))):
            raise ValueError('Invalid elevation grid')

    def elevation(self, lon, lat):
        if not (self.west <= lon <= self.east and self.south <= lat <= self.north):
            raise ValueError('This route extends outside the terrain grid. Choose the flat baseline.')
        x = (lon - self.west) / (self.east - self.west) * (self.width - 1)
        y = (self.north - lat) / (self.north - self.south) * (self.height - 1)
        col, row = min(self.width - 2, int(x)), min(self.height - 2, int(y))
        fx, fy = x - col, y - row
        nw = row * self.width + col
        sw = nw + self.width
        z = self.heights
        # Use the same cell diagonal as the rendered terrain.
        if fx + fy <= 1:
            return z[nw] * (1 - fx - fy) + z[nw + 1] * fx + z[sw] * fy
        return z[sw + 1] * (fx + fy - 1) + z[nw + 1] * (1 - fy) + z[sw] * (1 - fx)

    def profile(self, graph, route, vehicle, base_speed, packs=0, capacity=None, pack_kg=10, *, payload_kg=None):
        elevations = [self.elevation(*graph.nodes[node][:2]) for node in route['nodes']]
        links = [graph.edges[index] for index in route['edges']]
        distances = [0.0]
        for _, _, length, _ in links:
            distances.append(distances[-1] + length)

        def elevation_at(distance):
            right = max(1, bisect_left(distances, distance))
            fraction = (distance - distances[right - 1]) / (distances[right] - distances[right - 1])
            return elevations[right - 1] + fraction * (elevations[right] - elevations[right - 1])

        segments = []
        for index, (_, _, length, road_class) in enumerate(links):
            midpoint = distances[index] + length / 2
            low = max(0, midpoint - GRADE_WINDOW_M / 2)
            high = min(distances[-1], midpoint + GRADE_WINDOW_M / 2)
            grade = (elevation_at(high) - elevation_at(low)) / (high - low)
            segments.append((length / 1000, road_class, max(-MAX_GRADE, min(MAX_GRADE, grade))))

        if capacity is None:
            capacity = VEHICLE_PROFILES.get(vehicle, {}).get('capacity_packs', packs)
        load_fraction = payload_fraction(packs, capacity, pack_kg, payload_kg=payload_kg)
        if vehicle in CUSTOM_FUEL_FACTORS:
            vehicle_factor = vehicle.removeprefix('custom_')
            _, uphill = CUSTOM_FUEL_FACTORS[vehicle]
        else:
            vehicle_factor = 'car'
            if vehicle in ('truck', 'elf_van', 'elf_dropside', 'l300', 'six_wheeler'):
                vehicle_factor = 'truck'
            elif vehicle == 'motorcycle':
                vehicle_factor = 'motorcycle'
            _, _, uphill = FUEL_ASSUMPTIONS[vehicle]
        cargo_penalty = {
            'truck': .18, 'elf_van': .16, 'l300': .12, 'elf_dropside': .17,
            'six_wheeler': .20, 'hilux': .10, 'innova': .08, 'vios': .07,
            'car': .08, 'motorcycle': .05,
        }.get(vehicle.removeprefix('custom_'), .12)
        outbound_load_factor = 1 - cargo_penalty * load_fraction
        cargo_kg = packs * pack_kg

        def accumulate(segments, direction, load_factor):
            minutes = [0.0]
            fuel_km = 0.0
            for km, road_class, grade in segments:
                grade *= direction
                road_speed, road_fuel = ROAD_FACTORS.get(road_class, (.90, 1.0))
                speed = base_speed * speed_factor(vehicle_factor, grade) * road_speed * load_factor
                grade_fuel = 1 + uphill * grade if grade >= 0 else max(.55, 1 + 2.5 * grade)
                minutes.append(minutes[-1] + km / speed * 60)
                fuel_km += km * road_fuel * grade_fuel
            return minutes, fuel_km

        outbound, outbound_fuel = accumulate(segments, 1, outbound_load_factor)
        returning, return_fuel = accumulate(reversed(segments), -1, 1.0)
        return {'distance_km': distances[-1] / 1000,
                'outbound_cumulative_min': outbound, 'return_cumulative_min': returning,
                'outbound_fuel_km': outbound_fuel, 'return_fuel_km': return_fuel,
                'cargo_kg': cargo_kg, 'load_fraction': load_fraction}


@lru_cache(maxsize=1)
def load_terrain():
    try:
        raw = TERRAIN_FILE.read_bytes()
        return TerrainGrid(json.loads(raw), hashlib.sha256(raw).hexdigest())
    except (OSError, TypeError, ValueError, KeyError) as error:
        raise ValueError('Terrain-aware mode requires the bundled elevation grid. Choose the flat baseline.') from error
