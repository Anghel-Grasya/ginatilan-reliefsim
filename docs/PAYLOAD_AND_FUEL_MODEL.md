# Payload-aware vehicle speed and fuel model

Each dispatch is recalculated from the selected vehicle, relief packs loaded,
configured pack weight, road class, and terrain elevation.

- Each vehicle profile has an individual base speed, capacity, fuel rate, and
  illustrative tank size.
- Cargo mass is packs loaded multiplied by the scenario's configured kilograms
  per pack.
- The illustrative payload fraction is cargo mass divided by the rated pack
  count multiplied by a 10 kg reference pack mass. This reference is the
  existing default pack mass, not a manufacturer-verified payload limit.
- Outbound speed is reduced as cargo approaches rated capacity. Empty return
  trips use the zero-cargo speed profile.
- Road grade and road class adjust segment speeds and fuel consumption.
- Outbound and return fuel are tracked separately for every vehicle.
- Fuel feasibility is reported separately; a zero remaining-fuel value does
  not mean that a trip was possible when cumulative consumption exceeded the
  illustrative tank size.
