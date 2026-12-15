# Payload-aware vehicle speed and fuel model

Each dispatch is recalculated from the selected vehicle, relief packs loaded,
configured pack weight, road class, and terrain elevation.

- Each vehicle profile has an individual base speed, capacity, fuel rate, and
  illustrative tank size.
- Cargo mass is packs loaded multiplied by the scenario's configured kilograms
  per pack.
- Outbound speed is reduced as cargo approaches rated capacity. Empty return
  trips use the zero-cargo speed profile.
- Road grade and road class adjust segment speeds and fuel consumption.
- Outbound and return fuel are tracked separately for every vehicle.
