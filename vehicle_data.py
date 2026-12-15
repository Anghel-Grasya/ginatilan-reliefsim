"""Editable ReliefSim1 vehicle profiles and their evidence status."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PROFILE_FILE = ROOT / 'data' / 'vehicle_evidence' / 'vehicle_profiles.json'

REQUIRED = ('label', 'capacity_packs', 'base_speed_kph', 'fuel_l_per_100km', 'data_status')


def load_vehicle_profiles(path=None):
    file = Path(path) if path else PROFILE_FILE
    data = json.loads(file.read_text(encoding='utf-8'))
    if data.get('schema_version') != 1 or not isinstance(data.get('vehicles'), dict):
        raise ValueError('Invalid vehicle profile registry')
    profiles = data['vehicles']
    for key, profile in profiles.items():
        if not isinstance(profile, dict) or any(field not in profile for field in REQUIRED):
            raise ValueError(f'Invalid vehicle profile: {key}')
        if (not isinstance(profile['capacity_packs'], int) or profile['capacity_packs'] <= 0
                or not isinstance(profile['base_speed_kph'], (int, float)) or profile['base_speed_kph'] <= 0
                or not isinstance(profile['fuel_l_per_100km'], (int, float)) or profile['fuel_l_per_100km'] <= 0):
            raise ValueError(f'Invalid numeric vehicle inputs: {key}')
        if profile['data_status'] not in ('illustrative_baseline', 'manufacturer_documented',
                                          'lgu_verified', 'field_measured'):
            raise ValueError(f'Unknown evidence status for {key}')
    return profiles


VEHICLE_PROFILES = load_vehicle_profiles()
VEHICLES = {
    key: {
        'label': profile['label'],
        'capacity': profile['capacity_packs'],
        'speed': float(profile['base_speed_kph']),
    }
    for key, profile in VEHICLE_PROFILES.items()
}
FUEL_L_PER_100KM = {
    key: float(profile['fuel_l_per_100km'])
    for key, profile in VEHICLE_PROFILES.items()
}
TANK_LITRES = {
    key: float(profile.get('tank_litres', 100 if profile['capacity_packs'] >= 120 else 60))
    for key, profile in VEHICLE_PROFILES.items()
}


def vehicle_evidence_summary():
    return {
        key: {
            'data_status': profile['data_status'],
            'manufacturer_source': profile.get('manufacturer_source'),
            'lgu_record_id': profile.get('lgu_record_id'),
            'local_speed_sample_id': profile.get('local_speed_sample_id'),
            'fuel_test_id': profile.get('fuel_test_id'),
        }
        for key, profile in VEHICLE_PROFILES.items()
    }
