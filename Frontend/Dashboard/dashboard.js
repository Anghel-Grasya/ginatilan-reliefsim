document.addEventListener("DOMContentLoaded",()=>{

const store = window.ReliefSimSimulationState;



const getState=()=>{


return store ? store.getState() : null;

};


const getRuns=()=>{


const runs=store ? store.getPreviewRuns() : [];

return Array.isArray(runs)
? runs.filter(run=>
    typeof run?.scenario?.name==="string" &&
    Array.isArray(run?.result?.destinations)
)
: [];

};


const strategyLabel=strategy=>{

if(strategy==="nearest")return "Closest-first";
if(strategy==="priority")return "Highest-need-first";

return strategy || "Not recorded";

};




// NEW SIMULATION

const newBtn=
document.getElementById("newSimulationBtn");


if(newBtn){

newBtn.onclick=()=>{

window.location.href=
"/Frontend/simulationSetup/simulation.html";

};

}




// OPEN GIS

const gisBtn=
document.getElementById("openGIS");


if(gisBtn){

gisBtn.onclick=()=>{

window.location.href=
"/Frontend/GIS/gis.html";

};

}




// QUICK ACTIONS

document
.querySelectorAll("[data-link]")
.forEach(btn=>{

btn.addEventListener("click",()=>{

window.location.href=
btn.dataset.link;

});

});






// Resume the single saved setup. Completed runs stay in the Results history.
const loadScenario = document.getElementById("loadScenarioBtn");
const updateResumeButton = () => {
    loadScenario.hidden = !store?.hasSavedSetup();
};
loadScenario.onclick = () => {
    window.location.href = "/Frontend/simulationSetup/simulation.html";
};
updateResumeButton();
store?.subscribe(updateResumeButton);

// SUMMARY CARDS


function updateCards(){


const state=getState();
const runs=getRuns();
const latestResult=runs[0]?.result;




const simulationRuns =
document.getElementById("simulationRuns");


const vehicleCount =
document.getElementById("vehicleCount");


const resourceCount =
document.getElementById("resourceCount");


const centerCount =
document.getElementById("centerCount");



if(simulationRuns){

simulationRuns.textContent =
runs.length;

}



if(vehicleCount){

vehicleCount.textContent =
Number.isInteger(state?.vehicleCount)
? state.vehicleCount
: "Not set";

}



if(resourceCount){

resourceCount.textContent =
Number.isInteger(state?.availablePacks)
? state.availablePacks
: "Not set";

}



if(centerCount){

centerCount.textContent =
Array.isArray(latestResult?.destinations)
? latestResult.destinations.length
: "—";

}

const vehicleSummary =
document.getElementById("vehicleSummary");

if(vehicleSummary && state){

vehicleSummary.textContent =
`${state.vehicleCount} ${window.ReliefSimSimulationState.getVehicleProfile(state).label}${state.vehicleCount===1?"":"s"} in current setup`;

}

const centerCountDetail =
document.getElementById("centerCountDetail");

if(centerCountDetail && latestResult){

centerCountDetail.textContent="From most recent Python run";

}

if(latestResult){
    const fuel=document.getElementById("dashboardFuel");
    const speed=document.getElementById("dashboardSpeed");
    const distance=document.getElementById("dashboardDistance");
    const completion=document.getElementById("dashboardCompletion");
    if(fuel) fuel.textContent=latestResult.travel ? `${latestResult.travel.fuel_l.toFixed(2)} L` : "N/A";
    if(speed) speed.textContent=latestResult.travel?.average_speed_kph == null ? "—" : `${latestResult.travel.average_speed_kph.toFixed(1)} km/h`;
    if(distance) distance.textContent=latestResult.travel ? `${latestResult.travel.distance_km.toFixed(2)} km` : "N/A";
    if(completion) completion.textContent=`${latestResult.demand ? (latestResult.delivered / latestResult.demand * 100).toFixed(1) : "0.0"}%`;
}

}



updateCards();







// RECENT SIMULATIONS


function loadRecent() {
    const table = document.getElementById("recentSimulationBody");
    const simulations = getRuns();
    const note = document.getElementById("latestRunNote");
    table.replaceChildren();
    note.hidden = !simulations.length;
    if (!simulations.length) {
        const cell = table.insertRow().insertCell();
        cell.colSpan = 4;
        cell.textContent = "No completed simulation runs in this browser session.";
        return;
    }

    const latest = simulations[0].result;
    const blocked = latest.blocked?.length || 0;
    note.textContent = `Latest run · ${latest.delivered} of ${latest.demand} packs delivered · ${latest.unmet} unmet`
        + (blocked ? ` · ${blocked} blocked road link(s)` : "");
    simulations.forEach(({scenario, result, savedAt}, index) => {
        const row = table.insertRow();
        const link = document.createElement("a");
        link.href = index ? `/Frontend/comparison.html?run=${index}` : "/Frontend/results.html";
        link.textContent = scenario.name;
        link.title = index ? "Compare with the latest run" : "View latest results";
        row.insertCell().append(link);
        row.insertCell().textContent = strategyLabel(result.strategy);
        const minutes = Number.isFinite(result.delivery_completed_min) && result.delivered > 0
            ? ` · ${result.delivery_completed_min.toFixed(1)} min` : "";
        row.insertCell().textContent = `${result.delivered} packs${minutes}`;
        row.insertCell().textContent = savedAt && Number.isFinite(Date.parse(savedAt))
            ? new Date(savedAt).toLocaleString("en-PH", {dateStyle: "medium", timeStyle: "short"})
            : "This session";
    });
}

loadRecent();
window.addEventListener("pageshow", event => {
    if (event.persisted) {
        updateCards();
        loadRecent();
        updateResumeButton();
    }
});

// CUSTOM SCENARIO


const custom=
document.getElementById("customScenario");


if(custom){

custom.onclick=()=>{

window.location.href=
"/Frontend/simulationSetup/simulation.html";

};

}




});