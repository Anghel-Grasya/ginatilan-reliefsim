# Terrain-aware speed and fuel

The terrain-aware model is an optional planning estimate. Choose it under **Travel model** on the Delivery Strategy step in Simulation Setup. The flat baseline keeps the original constant-speed timing. Both modes use the same shortest-distance paths, road closures, vehicle capacities, and loading and unloading rules.

## Speed and time

Python samples metre elevations at road nodes from the bundled Mapzen grid. Live 3D displays a separate NASA SRTM grid. Both surfaces use the same triangle interpolation rule, but their sampled heights can differ. Switching visual terrain leaves the Python model unchanged. At the centre of each road link, it measures elevation change over a 300 m window along the route, shortened at the route ends. Grade is rise divided by horizontal distance, capped at −20% to +20%. The return traverses the same links in reverse and reverses the grade sign.

For each link, modeled speed in km/h equals **flat vehicle speed × road-class speed factor × grade speed factor**. The grade speed factor is linearly interpolated between the values below. Link driving minutes equal **60 × link distance in km ÷ modeled speed in km/h**. Python sums the link times for dispatch and sends the cumulative times to Live 3D for vehicle motion.

| Vehicle | Flat speed (km/h) | −20% | −10% | −4% | 0% | +4% | +8% | +12% | +20% |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Truck | 25 | 0.55 | 0.80 | 1.05 | 1.00 | 0.80 | 0.55 | 0.40 | 0.25 |
| Car | 35 | 0.60 | 0.85 | 1.05 | 1.00 | 0.90 | 0.72 | 0.58 | 0.40 |
| Motorcycle | 30 | 0.60 | 0.85 | 1.05 | 1.00 | 0.92 | 0.80 | 0.68 | 0.50 |

| OpenStreetMap highway class | Speed factor | Fuel factor |
| --- | ---: | ---: |
| Track, path, footway, bridleway | 0.72 | 1.18 |
| Unclassified, residential, service, tertiary | 0.86 | 1.08 |
| Secondary, primary, trunk | 1.00 | 1.00 |
| Other | 0.90 | 1.00 |

## Fuel

Link fuel in litres equals **link distance in km × full-load rate in L/100 km ÷ 100 × road-class fuel factor × grade fuel factor × load factor**.

- Uphill grade factor is `1 + k × grade`. On flat or downhill links it is `max(0.55, 1 + 2.5 × grade)`. Enter +5% as 0.05 in these formulas.
- Load factor is `r + (1 − r) × packs carried ÷ pack capacity`, where `r` is the empty-to-full rate ratio. Each outbound leg uses its actual dispatched pack count. Each return carries zero packs.

| Vehicle | Full-load rate (L/100 km) | Empty-to-full ratio `r` | Uphill coefficient `k` |
| --- | ---: | ---: | ---: |
| Truck | 28 | 0.70 | 7 |
| Car | 9 | 0.90 | 5 |
| Motorcycle | 3 | 0.90 | 4 |

The figures are illustrative coefficients adapted from Keith's PR #15. They have no local calibration or fleet measurements. Pack count is a proxy for vehicle loading. The model covers driving fuel only and omits idling, acceleration, handling, traffic, and fuel prices. Fleet average speed divides total driven kilometres by total vehicle driving hours. An unreachable receiver contributes zero driving and fuel. Average speed is unavailable if there was no driving.

## Evidence and limits

- The elevation source is modeled ground height. The resampled grid is roughly 55–58 m apart here, so it cannot resolve individual road structures or reliably measure steep grades on short links. The window and cap limit sensitivity to local height noise. [Bundled GIS data and attribution](/assets/gis/ATTRIBUTION.md) · [Mapzen Terrain Tiles registry](https://registry.opendata.aws/terrain-tiles/)
- Road tags supply a class proxy. The graph and tags alone cannot establish actual surface, legal access, or disaster passability. [Bundled GIS data and attribution](/assets/gis/ATTRIBUTION.md)
- Link distance, road class, grade, and vehicle characteristics are defensible modeling inputs. The cited study motivates the approach. Its vehicle measurements and coefficients were not used as values for Ginatilan. [NREL route fuel estimation study](https://afdc.energy.gov/files/u/publication/navigation_api_route_fuel_saving.pdf)

For reproducibility, `POST /api/simulate` accepts `terrain_model: true`. Python gives the model identifier and the elevation snapshot SHA-256 in `result.travel`. Invalid or missing terrain data produces a clear error for this mode. The flat baseline can still run.
