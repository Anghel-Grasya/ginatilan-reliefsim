document.addEventListener("DOMContentLoaded",()=>{

lucide.createIcons();



const getState=()=>{

return window.simulationState ||
window.SimulationState ||
window.simulationData ||
null;

};




// NEW SIMULATION

const newBtn=
document.getElementById("newSimulationBtn");


if(newBtn){

newBtn.onclick=()=>{

window.location.href=
"../simulationSetup/simulation.html";

};

}




// OPEN GIS

const gisBtn=
document.getElementById("openGIS");


if(gisBtn){

gisBtn.onclick=()=>{

window.location.href=
"../GIS/gis.html";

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
"../simulationSetup/simulation.html";


};

}







// SUMMARY CARDS


function updateCards(){


const state=getState();



const simulations =
state?.simulations ||
state?.runs ||
[];


const vehicles =
state?.vehicles ||
[];


const resources =
state?.resources ||
[];


const centers =
state?.receivingCenters ||
[];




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
simulations.length || "--";

}



if(vehicleCount){

vehicleCount.textContent =
vehicles.length || "--";

}



if(resourceCount){

resourceCount.textContent =
resources.length || "--";

}



if(centerCount){

centerCount.textContent =
centers.length || "--";

}



}



updateCards();







// RECENT SIMULATIONS


function loadRecent(){


const table=
document.getElementById("recentSimulationBody");


if(!table)return;



const state=getState();



const simulations =
state?.simulations ||
state?.runs ||
[];




if(simulations.length===0){


table.innerHTML=`

<tr>

<td colspan="4">

No simulations yet.

</td>

</tr>

`;

return;

}





table.innerHTML="";



simulations.forEach(sim=>{


const row=
document.createElement("tr");



row.innerHTML=`

<td>
${sim.name || sim.scenario || "Unnamed"}
</td>

<td>
${sim.strategy || "N/A"}
</td>

<td>
${sim.status || "Completed"}
</td>

<td>
${sim.date || "-"}
</td>

`;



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
"../simulationSetup/simulation.html";


};


}






// CUSTOM SCENARIO


const custom=
document.getElementById("customScenario");


if(custom){

custom.onclick=()=>{

window.location.href=
"../simulationSetup/simulation.html";

};

}




});