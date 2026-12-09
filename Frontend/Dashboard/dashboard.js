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






});