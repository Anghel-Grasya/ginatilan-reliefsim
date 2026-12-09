import csv
import json
import tempfile
import unittest
from pathlib import Path

from lgu_scenario import (
    EVENT_DATE, FACILITIES_FILE, FACILITY_YEAR, POPULATION_FILE, SCENARIO_FILE, TOTALS,
    load_kit, reference_scenario,
)
from simulation import RoadGraph


def write_csv(folder, name, records):
    with (folder / name).open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=records[0])
        writer.writeheader()
        writer.writerows(records)


class ReferenceScenarioTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.points = [[123.3 + index * .001, 9.5] for index in range(5)]
        # Add a separate component to exercise network topology independently of snapping.
        isolated = [[123.3, 9.502], [123.301, 9.502]]
        road_file = self.folder / "roads.geojson"
        road_file.write_text(json.dumps({"features": [
            {"geometry": {"type": "LineString", "coordinates": points}}
            for points in (self.points, isolated)
        ]}), encoding="utf-8")
        self.graph = RoadGraph(road_file)
        self.boundary = {"features": [{"geometry": {"type": "Polygon", "coordinates": [[
            [123.29, 9.49], [123.32, 9.49], [123.32, 9.51], [123.29, 9.51], [123.29, 9.49],
        ]]}}]}

        families = [12, 40, 60, 200]
        self.population = [
            {"barangay": f"Test {index}", "event_date": EVENT_DATE,
             **{field: total if index == 4 else 0 for field, total in TOTALS.items()}}
            for index in range(14)
        ]
        for row, count in zip(self.population, families):
            row["affected_families_2021"] = count
        self.population[4]["affected_families_2021"] -= sum(families)
        write_csv(self.folder, POPULATION_FILE, self.population)

        sites = []
        for index in range(21):
            point = (self.points + isolated)[index % 7]
            sites.append({
                "facility_id": f"site-{index}", "facility_name": f"Test site {index}",
                "barangay_as_listed": f"Brgy. Test {index - 1}", "source_year": FACILITY_YEAR,
                "coordinate_status": "missing" if index == 20 else "provided",
                "validation_note": "name/address mismatch in source; verify before use" if index == 19 else "",
                "longitude": "" if index == 20 else point[0],
                "latitude": "" if index == 20 else point[1],
            })
        self.facilities = sites
        write_csv(self.folder, FACILITIES_FILE, sites)
        self.manifest = {
            "event_date": EVENT_DATE,
            "historical_reference": {
                "affected_families_municipality": TOTALS["affected_families_2021"],
                "affected_persons_municipality": TOTALS["affected_persons_2021"],
            },
            "candidate_dispatch_origin": {
                "source_facility_id": sites[0]["facility_id"],
                "longitude": self.points[0][0], "latitude": self.points[0][1],
            },
            "candidate_receiving_destinations": [
                {"facility_id": sites[i]["facility_id"], "facility_name": sites[i]["facility_name"],
                 "longitude": self.points[i][0], "latitude": self.points[i][1],
                 "barangay": f"Test {i - 1}", "affected_families_2021": count,
                 "assumed_demand_packs": 99999}
                for i, count in enumerate(families, 1)
            ],
            "simulation_assumptions": {
                "packs_per_affected_family": 2, "available_packs_at_start": 150,
                "fleet": [{"type": "truck", "vehicle_id": vehicle, "capacity_packs": 100}
                          for vehicle in ("test-a", "test-b")],
                "vehicle_speed_kph": 25, "loading_minutes_per_pack": .15, "unloading_minutes_per_pack": .1,
                "roads_2021_verified_open_or_closed": False,
                "delivery_sites_2021_confirmed": False,
                "all_fleet_and_travel_parameters_are_illustrative": True,
            },
        }
        self.write_manifest()

    def write_manifest(self):
        (self.folder / SCENARIO_FILE).write_text(json.dumps(self.manifest), encoding="utf-8")

    def run_reference(self, scenario="odette", **settings):
        return reference_scenario(self.graph, self.boundary, self.folder, {"scenario": scenario, **settings})

    def test_source_quality_and_opt_in(self):
        preview = self.run_reference()
        self.assertEqual(preview["totals"], TOTALS)
        self.assertEqual(len(preview["population"]), 14)
        self.assertEqual(len(preview["facilities"]), 21)
        self.assertEqual(sum(site["has_coordinates"] for site in preview["facilities"]), 20)
        self.assertTrue(preview["facilities"][19]["needs_verification"])
        self.assertFalse(preview["facilities"][20]["has_coordinates"])
        self.assertEqual(preview["event_date"][:4], "2021")
        self.assertEqual(preview["facility_year"], 2022)
        self.assertEqual(preview["runs"], [])
        self.assertNotIn("assumed_demand_packs", preview["receiving"][0])
        with self.assertRaisesRegex(ValueError, "boolean"):
            self.run_reference(assume_demand="true")

    def test_audit_rejects_changed_totals_and_invalid_coordinates(self):
        self.population[0]["affected_families_2021"] += 1
        write_csv(self.folder, POPULATION_FILE, self.population)
        with self.assertRaisesRegex(ValueError, "totals check"):
            load_kit(self.folder)
        self.population[0]["affected_families_2021"] -= 1
        write_csv(self.folder, POPULATION_FILE, self.population)
        self.facilities[0]["latitude"] = "NaN"
        write_csv(self.folder, FACILITIES_FILE, self.facilities)
        with self.assertRaisesRegex(ValueError, "coordinate pair"):
            load_kit(self.folder)

    def test_paired_runs_share_inputs_and_respect_service_rates(self):
        result = self.run_reference(assume_demand=True)
        self.assertEqual(result, self.run_reference(assume_demand=True))
        near, priority = result["runs"]
        self.assertEqual([run["strategy"] for run in result["runs"]], ["nearest", "priority"])
        for key in ("start", "graph_sha256", "seed", "stock", "fleet", "demand", "blocked"):
            self.assertEqual(near[key], priority[key])
        self.assertEqual(near["demand"], 2 * sum((12, 40, 60, 200)))
        self.assertEqual(result["receiving"][0]["assumed_demand_packs"], 24)
        self.assertNotEqual([s["delivered"] for s in near["destinations"]],
                            [s["delivered"] for s in priority["destinations"]])
        for run in result["runs"]:
            self.assertEqual(run["delivered"] + run["unmet"], run["demand"])
            self.assertEqual(run["delivered"] + run["unused_stock"], run["stock"])
            events = run["playback"]["events"]
            self.assertEqual([event["type"] for event in events[:4]], ["REQUEST"] * 4)
            trip = [event for event in events if event["trip_id"] == 1]
            self.assertEqual([event["type"] for event in trip], [
                "LOAD", "LOAD_COMPLETE", "DEPART", "ARRIVE", "DELIVER", "RETURN_DEPART",
                "RETURN_ARRIVE", "AVAILABLE",
            ])
            self.assertLessEqual(trip[0]["quantity"], 100)
            self.assertAlmostEqual(trip[2]["minute"] - trip[0]["minute"], trip[0]["quantity"] * .15)
            self.assertAlmostEqual(trip[4]["minute"] - trip[3]["minute"], trip[0]["quantity"] * .1)

    def test_single_closure_keeps_every_candidate_and_never_adds_links(self):
        baseline = self.run_reference(assume_demand=True)
        closure = self.run_reference("closure", assume_demand=True)
        self.assertEqual(len(closure["blocked"]), 1)
        self.assertEqual([site["node"] for site in baseline["receiving"]],
                         [site["node"] for site in closure["receiving"]])
        self.assertTrue(any(not site["reachable"] for site in closure["receiving"]))
        self.assertTrue(all(site["reachable"] for site in baseline["receiving"]))
        open_links = {frozenset(edge[:2]) for index, edge in enumerate(self.graph.edges)
                      if index not in closure["blocked"]}
        for run in closure["runs"]:
            for site in run["destinations"]:
                if not site["reachable"]:
                    self.assertEqual(site["delivered"], 0)
                    self.assertEqual(site["unmet"], site["demand"])
                    self.assertNotIn(site["id"], run["playback"]["routes"])
            for route in run["playback"]["routes"].values():
                self.assertEqual(route["return_nodes"], route["nodes"][::-1])
                for a, b in zip(route["nodes"], route["nodes"][1:]):
                    self.assertIn(frozenset((a, b)), open_links)

    def test_disconnected_point_and_rejected_depot_stay_unmet(self):
        destination = self.manifest["candidate_receiving_destinations"][0]
        destination["latitude"] = self.facilities[1]["latitude"] = 9.502
        destination["longitude"] = self.facilities[1]["longitude"] = 123.3
        write_csv(self.folder, FACILITIES_FILE, self.facilities)
        self.write_manifest()
        disconnected = self.run_reference(assume_demand=True)
        self.assertIn("Different road component", disconnected["receiving"][0]["warning"])
        self.assertFalse(disconnected["receiving"][0]["reachable"])

        self.manifest["candidate_dispatch_origin"]["latitude"] = self.facilities[0]["latitude"] = 9.5005
        write_csv(self.folder, FACILITIES_FILE, self.facilities)
        self.write_manifest()
        rejected = self.run_reference(max_snap_m=1, assume_demand=True)
        self.assertIsNone(rejected["depot"]["node"])
        self.assertGreater(rejected["depot"]["snap_distance_m"], 1)
        for run in rejected["runs"]:
            self.assertEqual(run["demand"], run["unreachable_demand"])
            self.assertEqual(run["delivered"], 0)
            self.assertEqual(run["playback"]["vehicles"], [])
            self.assertFalse(run["playback"]["routes"])


class LocalKitAudit(unittest.TestCase):
    def test_local_kit_when_present(self):
        from server import GRAPH, WORLD, lgu_folder

        folder = lgu_folder()
        if not folder.is_dir():
            self.skipTest("Local LGU kit is not present in this checkout")
        output = reference_scenario(GRAPH, WORLD["boundary"], folder, {
            "scenario": "odette", "assume_demand": True,
        })
        self.assertEqual(len(output["receiving"]), 4)
        self.assertEqual(sum(site["needs_verification"] for site in output["facilities"]), 2)
        self.assertTrue(any(site["reachable"] for site in output["receiving"]))
        self.assertTrue(all(run["delivered"] > 0 and run["playback"]["routes"] for run in output["runs"]))


if __name__ == "__main__":
    unittest.main()
