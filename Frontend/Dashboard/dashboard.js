document.addEventListener("DOMContentLoaded",()=>{

lucide.createIcons();



const getState=()=>{

const store=window.ReliefSimSimulationState;

return store ? store.getState() : null;

};


const getRuns=()=>{

const store=window.ReliefSimSimulationState;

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






// LOAD SCENARIO

const loadScenario=
document.getElementById("loadScenarioBtn");


if(loadScenario){

loadScenario.onclick=()=>{


const state=getState();


const scenarios=
state?.scenarios || [];



if(!scenarios.length){

alert(
"No saved scenarios available."
);

return;

}



window.location.href=
"/Frontend/simulationSetup/simulation.html";


};

}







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







// ODETTE SCENARIO


const odette=
document.getElementById("odetteScenario");



if(odette){


odette.onclick=()=>{


const state=getState();


const scenarios=
state?.scenarios || [];



const odetteScenario=
scenarios.find(item=>{

return (
item.name &&
item.name
.toLowerCase()
.includes("odette")
);

});



if(!odetteScenario){

alert(
"Odette reference scenario unavailable."
);

return;

}



window.location.href=
"/Frontend/simulationSetup/simulation.html";


};


}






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