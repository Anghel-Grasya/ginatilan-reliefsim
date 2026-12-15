import unittest

from simulation import VEHICLES
from terrain import FUEL_L_PER_100KM
from vehicle_data import VEHICLE_PROFILES, vehicle_evidence_summary


class VehicleDataTests(unittest.TestCase):
    def test_registry_preserves_reliefsims_vehicle_models(self):
        expected = {
            'truck': ('Truck', 100, 25.0, 28.0),
            'elf_van': ('Isuzu Elf Closed Van', 140, 40.0, 15.0),
            'l300': ('Mitsubishi L300 FB', 60, 45.0, 10.5),
            'elf_dropside': ('Isuzu Elf Dropside', 120, 40.0, 16.0),
            'six_wheeler': ('Isuzu 6-Wheeler Cargo Truck', 250, 35.0, 23.0),
            'hilux': ('Toyota Hilux Pickup', 45, 50.0, 9.5),
            'innova': ('Toyota Innova', 35, 50.0, 8.5),
            'vios': ('Toyota Vios', 20, 50.0, 7.5),
            'car': ('Car', 30, 35.0, 9.0),
            'motorcycle': ('Motorcycle', 10, 30.0, 3.0),
        }
        self.assertEqual(set(VEHICLE_PROFILES), set(expected))
        for key, (label, capacity, speed, fuel) in expected.items():
            self.assertEqual(VEHICLES[key], {'label': label, 'capacity': capacity, 'speed': speed})
            self.assertEqual(FUEL_L_PER_100KM[key], fuel)

    def test_existing_profiles_are_explicitly_illustrative(self):
        statuses = {item['data_status'] for item in vehicle_evidence_summary().values()}
        self.assertEqual(statuses, {'illustrative_baseline'})
