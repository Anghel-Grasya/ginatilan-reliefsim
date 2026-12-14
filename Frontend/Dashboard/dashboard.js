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
`${state.vehicleCount} ${state.vehicleType}${state.vehicleCount===1?"":"s"} in current setup`;

}

const centerCountDetail =
document.getElementById("centerCountDetail");

if(centerCountDetail && latestResult){

centerCountDetail.textContent="From most recent Python run";

}


}



updateCards();







// RECENT SIMULATIONS


function loadRecent(){


const table=
document.getElementById("recentSimulationBody");


if(!table)return;



const simulations=getRuns();




if(simulations.length===0){


table.innerHTML=`

<tr>

<td colspan="4">No completed simulation runs in this browser session.</td>

</tr>

`;

return;

}





table.textContent="";



simulations.forEach(sim=>{


const row=
document.createElement("tr");



const values=[
sim.scenario.name,
strategyLabel(sim.result.strategy),
"Completed by Python",
"Current browser session",
];

values.forEach(value=>{

const cell=document.createElement("td");
cell.textContent=String(value);
row.appendChild(cell);

});



table.appendChild(row);


});



}



loadRecent();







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