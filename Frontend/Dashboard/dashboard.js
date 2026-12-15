document.addEventListener("DOMContentLoaded", () => {

    // ==========================
    // NEW SIMULATION BUTTON
    // ==========================

    const buttons = document.querySelectorAll(".hero button");


    const newSimulationButton = buttons[0];


    if(newSimulationButton){

        newSimulationButton.addEventListener("click", () => {

            window.location.href =
            "../simulationSetup/simulation.html";

        });

    }





    // ==========================
    // LOAD SCENARIO BUTTON
    // ==========================


    const loadButton = buttons[1];


    if(loadButton){


        loadButton.addEventListener("click", () => {


            createScenarioModal();


        });


    }






    function createScenarioModal(){


        const modal = document.createElement("div");


        modal.className = "scenario-modal";



        modal.innerHTML = `

        <div class="modal-box">

            <h2>
            Load Scenario
            </h2>


            <p>
            Select an existing simulation scenario.
            </p>


            <button class="scenario-option">
            Baseline Scenario
            </button>


            <button class="scenario-option">
            Road Interruption Scenario
            </button>


            <button class="scenario-option">
            Emergency Scenario
            </button>


            <button class="close-modal">
            Cancel
            </button>


        </div>

        `;



        document.body.appendChild(modal);




        const close =
        modal.querySelector(".close-modal");



        close.addEventListener("click",()=>{

            modal.remove();

        });



        const options =
        modal.querySelectorAll(".scenario-option");



        options.forEach(option=>{


            option.addEventListener("click",()=>{


                alert(
                    option.textContent +
                    " loaded"
                );


                modal.remove();


            });


        });



    }







    // ==========================
    // CARD INTERACTION
    // ==========================


    const cards =
    document.querySelectorAll(".card");



    cards.forEach(card=>{


        card.addEventListener("click",()=>{


            card.classList.toggle("selected");


        });


    });

    try {
        const run = window.ReliefSimSimulationState?.getPreviewRun();
        const result = run?.result;
        if (result) {
            const text = (id, value) => {
                document.getElementById(id).textContent = value;
            };
            const fixed = (value, digits = 1) => Number.isFinite(value) ? value.toFixed(digits) : "N/A";
            const formatDuration = minutes => Number.isFinite(minutes) ? `${minutes.toFixed(1)} min` : "N/A";
            text("latestVehicle", `${result.fleet} × ${result.vehicle_label || result.vehicle}`);
            text("latestPacks", `${Number(result.total_packs_carried ?? result.delivered).toLocaleString()} packs`);
            text("latestCargo", `${fixed(result.total_cargo_weight_kg)} kg`);
            text("latestSpeed", `${fixed(result.outbound_average_speed_kph)} / ${fixed(result.return_average_speed_kph)} km/h`);
            text("latestTravel", `${formatDuration(result.outbound_travel_min)} / ${formatDuration(result.return_travel_min)}`);
            text("latestFuelLegs", `${fixed(result.outbound_fuel_l, 2)} / ${fixed(result.return_fuel_l, 2)} L`);
            text("latestFuel", `${fixed(result.fuel_consumed_l ?? result.fuel_used_l, 2)} L`);
            text("latestDeliveryTime", formatDuration(result.total_delivery_time_min ?? result.delivery_completed_min));
            document.getElementById("latestRun").hidden = false;
            const tripTable = document.getElementById("latestTripTable");
            const tripBody = tripTable.tBodies[0];
            tripBody.replaceChildren();
            for (const trip of result.trip_metrics || []) {
                const row = tripBody.insertRow();
                const values = [
                    trip.trip_id, trip.vehicle_label || result.vehicle_label || result.vehicle, trip.packs,
                    `${fixed(trip.cargo_weight_kg)} kg`, `${fixed(trip.max_payload_kg)} kg`,
                    `${fixed(trip.payload_utilization_pct)}%`,
                    `${fixed(trip.outbound_average_speed_kph)} / ${fixed(trip.return_average_speed_kph)} km/h`,
                    `${formatDuration(trip.outbound_travel_min)} / ${formatDuration(trip.return_travel_min)}`,
                    `${fixed(trip.outbound_fuel_l, 2)} / ${fixed(trip.return_fuel_l, 2)} L`,
                    `${fixed(trip.total_fuel_l, 2)} L`,
                ];
                for (const value of values) row.insertCell().textContent = String(value);
            }
            document.getElementById("latestTrips").hidden =
                !Array.isArray(result.trip_metrics) || result.trip_metrics.length === 0;
        }
    } catch (error) {
        console.error("Could not display the latest ReliefSim run.", error);
    }






});