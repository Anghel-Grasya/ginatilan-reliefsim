// Illustrative mock records only. Replace this array with verified LGU facility data.
export const LOCATIONS = [
    {
        id: "depot-01", name: "Ginatilan Relief Depot", type: "depot", barangay: "Poblacion",
        lat: 9.5780, lng: 123.3180, status: "Ready", households_served: 0,
        packs_needed: 0, packs_delivered: 0, capacity: 1200, contact_person: "Mock Depot Coordinator",
        contact_number: "+63 900 000 0000", assigned_vehicles: ["Relief Truck 1", "Relief Truck 2"],
        distance_from_depot_km: 0, estimated_travel_time_min: 0,
        notes: "Mock depot record. Stock and contact details require confirmation.",
        total_packs_in_stock: 600, packs_dispatched: 400, packs_remaining: 200, vehicles_available: 2,
        serves: ["rc-01", "rc-02", "rc-03", "rc-04"]
    },
    {
        id: "rc-01", name: "Ginatilan Center A", type: "receiving_center", barangay: "Poblacion",
        lat: 9.5788, lng: 123.3165, status: "Active", households_served: 84,
        packs_needed: 120, packs_delivered: 90, capacity: 180, contact_person: "Mock Center Lead A",
        contact_number: "+63 900 000 0001", assigned_vehicles: ["Relief Truck 1"],
        distance_from_depot_km: 0.4, estimated_travel_time_min: 3,
        notes: "Mock receiving center. Confirm location and demand with the barangay."
    },
    {
        id: "rc-02", name: "Ginatilan Center B", type: "receiving_center", barangay: "San Roque",
        lat: 9.5892, lng: 123.3234, status: "Ready", households_served: 63,
        packs_needed: 100, packs_delivered: 0, capacity: 150, contact_person: "Mock Center Lead B",
        contact_number: "+63 900 000 0002", assigned_vehicles: ["Relief Truck 2"],
        distance_from_depot_km: 2.1, estimated_travel_time_min: 9,
        notes: "Mock receiving center. Access road may be closed in Road Test scenario."
    },
    {
        id: "rc-03", name: "Ginatilan Center C", type: "receiving_center", barangay: "Canorong",
        lat: 9.5689, lng: 123.3295, status: "Inaccessible", households_served: 51,
        packs_needed: 90, packs_delivered: 0, capacity: 120, contact_person: "Mock Center Lead C",
        contact_number: "+63 900 000 0003", assigned_vehicles: ["Relief Truck 1"],
        distance_from_depot_km: 2.5, estimated_travel_time_min: 12,
        notes: "Mock warning: route is marked inaccessible in the Road Test scenario."
    },
    {
        id: "rc-04", name: "Ginatilan Center D", type: "receiving_center", barangay: "Guiwanon",
        lat: 9.5831, lng: 123.3067, status: "Fully supplied", households_served: 42,
        packs_needed: 90, packs_delivered: 90, capacity: 140, contact_person: "Mock Center Lead D",
        contact_number: "+63 900 000 0004", assigned_vehicles: ["Relief Truck 2"],
        distance_from_depot_km: 1.8, estimated_travel_time_min: 8,
        notes: "Mock receiving center. Verify current stock before dispatch."
    }
];

export const PLACEHOLDER_ROADS = [
    [[9.5660, 123.3070], [9.5715, 123.3130], [9.5770, 123.3185], [9.5850, 123.3230], [9.5915, 123.3310]],
    [[9.5750, 123.3025], [9.5790, 123.3115], [9.5830, 123.3200], [9.5885, 123.3290], [9.5940, 123.3350]],
    [[9.5640, 123.3230], [9.5720, 123.3255], [9.5810, 123.3260], [9.5900, 123.3260]]
];
