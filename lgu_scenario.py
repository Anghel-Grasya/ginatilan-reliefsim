"""Load the local LGU reference kit and build a paired illustrative experiment."""

import csv
import json
from datetime import date
from pathlib import Path

from gis import component_sizes
from simulation import distance_m, run_dispatch

DEFAULT_SNAP_M = 100
SEED = 0
EVENT_DATE = "2021-12-16"
FACILITY_YEAR = 2022
SCENARIOS = ("odette", "closure")
TOTALS = {
    "affected_families_2021": 1888,
    "affected_persons_2021": 8007,
    "damaged_houses_totally_2021": 526,
    "damaged_houses_partially_2021": 1362,
}
POPULATION_FILE = "affected_population_odette_2021.csv"
FACILITIES_FILE = "evacuation_centers_ginatilan_2022.csv"
SCENARIO_FILE = "scenario_candidate_odette_2021.json"


def bounded_integer(value, label, minimum, maximum):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError(f"{label} must be an integer from {minimum} to {maximum}")
    return value


def number(value, label, minimum, maximum):
    if type(value) not in (int, float) or not minimum <= value <= maximum:
        raise ValueError(f"{label} must be a number from {minimum} to {maximum}")
    return value


def read_csv(folder, name):
    with (folder / name).open(encoding="utf-8-sig", newline="") as source:
        return list(csv.DictReader(source))


def coordinates(lon, lat):
    if lon == lat == "":
        return None
    try:
        return [number(float(lon), "Longitude", -180, 180),
                number(float(lat), "Latitude", -90, 90)]
    except (ValueError, TypeError) as error:
        raise ValueError("Invalid facility coordinate pair") from error


def load_population(folder):
    population = {}
    for row in read_csv(folder, POPULATION_FILE):
        barangay = row["barangay"].strip()
        if not barangay or barangay.casefold() in {name.casefold() for name in population}:
            raise ValueError("Population CSV contains an empty or duplicate barangay")
        if row["event_date"] != EVENT_DATE:
            raise ValueError("Population CSV does not match the Odette reference event date")
        population[barangay] = {
            field: bounded_integer(int(row[field]), field, 0, total)
            for field, total in TOTALS.items()
        }
    if len(population) != 14 or any(
        sum(row[field] for row in population.values()) != total
        for field, total in TOTALS.items()
    ):
        raise ValueError("Population CSV failed the 14-barangay and DROMIC totals check")
    return population


def load_facilities(folder):
    facilities = {}
    for row in read_csv(folder, FACILITIES_FILE):
        facility_id = row["facility_id"].strip()
        name = row["facility_name"].strip()
        barangay = row["barangay_as_listed"].strip()
        if not facility_id or facility_id in facilities or not name or not barangay:
            raise ValueError("Facility CSV contains an empty field or duplicate ID")
        if int(row["source_year"]) != FACILITY_YEAR:
            raise ValueError("Facility CSV must contain only 2022 source records")
        point = coordinates(row["longitude"].strip(), row["latitude"].strip())
        if row["coordinate_status"] != ("missing" if point is None else "provided"):
            raise ValueError(f"{facility_id} coordinate status conflicts with the coordinate fields")
        needs_verification = ("mismatch" in row["validation_note"].lower()
                              or "verify before use" in row["validation_note"].lower())
        facilities[facility_id] = {
            "id": facility_id, "name": name, "barangay_as_listed": barangay,
            "point": point, "needs_verification": needs_verification,
        }
    if len(facilities) != 21 or sum(site["point"] is not None for site in facilities.values()) != 20:
        raise ValueError("Facility CSV must contain 21 unique sites, 20 with coordinates")
    return facilities


def load_kit(folder):
    population = load_population(folder)
    facilities = load_facilities(folder)
    scenario = json.loads((folder / SCENARIO_FILE).read_text(encoding="utf-8-sig"))
    if date.fromisoformat(scenario["event_date"]).isoformat() != EVENT_DATE:
        raise ValueError("Scenario event date does not match the population CSV")
    for field, total in (("affected_families_municipality", TOTALS["affected_families_2021"]),
                         ("affected_persons_municipality", TOTALS["affected_persons_2021"])):
        if scenario["historical_reference"][field] != total:
            raise ValueError(f"Scenario historical reference disagrees with the CSV on {field}")

    def candidate(spec, id_field):
        site = facilities[spec[id_field]]
        if coordinates(spec.get("longitude", ""), spec.get("latitude", "")) != site["point"]:
            raise ValueError(f"Scenario coordinates disagree with the CSV for {site['id']}")
        return site

    depot = candidate(scenario["candidate_dispatch_origin"], "source_facility_id")
    receiving = []
    for spec in scenario["candidate_receiving_destinations"]:
        site = candidate(spec, "facility_id")
        barangay = spec["barangay"]
        if (site["name"] != spec["facility_name"]
                or site["barangay_as_listed"].removeprefix("Brgy. ") != barangay
                or spec["affected_families_2021"] != population[barangay]["affected_families_2021"]):
            raise ValueError(f"Scenario destination disagrees with the CSVs for {site['id']}")
        receiving.append({**site, "barangay": barangay})
    if (len(receiving) != 4 or len({site["id"] for site in receiving}) != 4
            or len({site["barangay"] for site in receiving}) != 4
            or depot["id"] in {site["id"] for site in receiving}):
        raise ValueError("Scenario needs a depot and four distinct receiving sites and barangays")

    assumptions = scenario["simulation_assumptions"]
    fleet = assumptions["fleet"]
    if (not isinstance(fleet, list) or not 1 <= len(fleet) <= 10
            or any(vehicle["type"] != "truck" for vehicle in fleet)
            or len({vehicle["vehicle_id"] for vehicle in fleet}) != len(fleet)):
        raise ValueError("Scenario requires a fleet of 1 to 10 trucks with distinct IDs")
    capacities = [bounded_integer(vehicle["capacity_packs"], "Truck capacity", 1, 10000)
                  for vehicle in fleet]
    if len(set(capacities)) != 1:
        raise ValueError("Scenario requires a common truck capacity")
    if any(assumptions[field] is not expected for field, expected in (
        ("roads_2021_verified_open_or_closed", False),
        ("all_fleet_and_travel_parameters_are_illustrative", True),
        ("delivery_sites_2021_confirmed", False),
    )):
        raise ValueError("Scenario must identify site, road and logistics assumptions as illustrative")
    config = {
        "packs_per_affected_family": bounded_integer(
            assumptions["packs_per_affected_family"], "Packs per family", 1, 50),
        "stock": bounded_integer(assumptions["available_packs_at_start"], "Starting stock", 0, 100000),
        "fleet": len(fleet),
        "capacity": capacities[0],
        "speed_kph": number(assumptions["vehicle_speed_kph"], "Truck speed", 1, 150),
        "loading_minutes_per_pack": number(assumptions["loading_minutes_per_pack"], "Loading rate", 0, 60),
        "unloading_minutes_per_pack": number(assumptions["unloading_minutes_per_pack"], "Unloading rate", 0, 60),
    }
    return population, facilities, depot, receiving, config


def inside_ring(point, ring):
    x, y = point
    inside = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:]):
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            inside = not inside
    return inside


def inside_boundary(point, boundary):
    for feature in boundary["features"]:
        geometry = feature["geometry"]
        polygons = geometry["coordinates"]
        if geometry["type"] == "Polygon":
            polygons = [polygons]
        for outline, *holes in polygons:
            if inside_ring(point, outline) and not any(inside_ring(point, hole) for hole in holes):
                return True
    return False


def snap(graph, site, max_snap_m, components, boundary):
    point = site["point"]
    result = {"node": None, "snap_distance_m": None, "component": None, "in_boundary": None}
    if point is None:
        return {**result, "warning": "Missing source coordinates"}
    result["in_boundary"] = inside_boundary(point, boundary)
    node = min(range(len(graph.nodes)), key=lambda index: distance_m(point, graph.nodes[index]))
    distance = distance_m(point, graph.nodes[node])
    result["snap_distance_m"] = round(distance, 2)
    if distance > max_snap_m:
        return {**result, "warning": f"Nearest road node exceeds the {max_snap_m:g} m snap limit"}
    warning = None if result["in_boundary"] else "Source coordinates fall outside the supplied boundary"
    return {**result, "node": node, "component": components[node], "warning": warning}


def closure_link(graph, start, receiving):
    """Prefer a single road link near a candidate that isolates it; otherwise detour."""
    open_paths = [
        graph.shortest(start, site["node"]) for site in receiving
        if start is not None and site["node"] is not None
    ]
    node_pairs = [pair for route in open_paths if route
                  for pair in reversed(list(zip(route["nodes"], route["nodes"][1:])))]
    fallback = None
    tested = set()
    for u, v in node_pairs:
        edge = next(edge for edge in graph.adj[u] if v in graph.edges[edge][:2])
        if edge in tested:
            continue
        tested.add(edge)
        if fallback is None:
            fallback = edge
        # If the endpoints cannot reconnect, this bridge separates a candidate's path.
        if graph.shortest(u, v, {edge}) is None:
            return [edge]
    return [] if fallback is None else [fallback]


def reference_scenario(graph, boundary, folder, request):
    if not isinstance(request, dict) or request.get("scenario") not in SCENARIOS:
        raise ValueError("Choose the Odette reference or hypothetical road closure scenario")
    assume_demand = request.get("assume_demand", False)
    if type(assume_demand) is not bool:
        raise ValueError("assume_demand must be a boolean")
    max_snap_m = number(request.get("max_snap_m", DEFAULT_SNAP_M), "Snap limit in metres", 1, 1000)
    terrain_model = request.get("terrain_model", True)
    if type(terrain_model) is not bool:
        raise ValueError("terrain_model must be a boolean")
    population, facilities, depot, receiving, config = load_kit(folder)
    components = {
        node: i for i, group in enumerate(component_sizes(graph), 1) for node in group
    }
    depot = {**depot, **snap(graph, depot, max_snap_m, components, boundary)}
    sites = [{**site, **snap(graph, site, max_snap_m, components, boundary)} for site in receiving]
    blocked = closure_link(graph, depot["node"], sites) if request["scenario"] == "closure" else []
    for site in sites:
        route = (graph.shortest(depot["node"], site["node"], set(blocked))
                 if depot["node"] is not None and site["node"] is not None else None)
        site["reachable"] = route is not None
        site["distance_m"] = route["distance_m"] if route else None
        if not route:
            site["warning"] = " · ".join(filter(None, (
                site["warning"],
                "Provisional depot could not be snapped" if depot["node"] is None else None,
                "Disconnected with the selected road closure" if blocked and site["node"] is not None
                and depot["component"] == site["component"] else None,
                "Different road component from the depot" if site["node"] is not None
                and depot["node"] is not None and depot["component"] != site["component"] else None,
            )))
    result = {
        "scenario": request["scenario"], "seed": SEED, "event_date": EVENT_DATE,
        "facility_year": FACILITY_YEAR, "totals": TOTALS, "population": population,
        "facilities": [{key: value for key, value in site.items() if key != "point"}
                       | {"has_coordinates": site["point"] is not None} for site in facilities.values()],
        "depot": depot, "receiving": sites,
        "max_snap_m": max_snap_m, "blocked": blocked, "assume_demand": assume_demand,
        "assumptions": config, "runs": [],
    }
    if assume_demand:
        for site in sites:
            families = population[site["barangay"]]["affected_families_2021"]
            site["assumed_demand_packs"] = families * config["packs_per_affected_family"]
        destinations = [{
            "id": site["id"], "name": site["name"], "node": site["node"],
            "demand": site["assumed_demand_packs"],
        } for site in sites]
        result["runs"] = [
            run_dispatch(
                graph, depot["node"], set(blocked), config["stock"], config["fleet"], destinations,
                sum(site["demand"] for site in destinations), "truck", strategy, True,
                {"scenario_id": request["scenario"], "seed": SEED},
                capacity=config["capacity"], speed=config["speed_kph"],
                pack_service=(config["loading_minutes_per_pack"], config["unloading_minutes_per_pack"]),
                facility_source="local_lgu_2022_candidates", terrain_model=terrain_model,
            )
            for strategy in ("nearest", "priority")
        ]
    return result
