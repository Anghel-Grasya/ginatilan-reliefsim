document.addEventListener("DOMContentLoaded", () => {


    // ==========================
    // ROAD FILTER BUTTONS
    // ==========================


    const filters =
    document.querySelectorAll(".filter");



    const mapStatus =
    document.querySelector("#map");



    filters.forEach(filter=>{


        filter.addEventListener("click",()=>{


            filters.forEach(item=>{

                item.classList.remove("active");

            });



            filter.classList.add("active");



            const selected =
            filter.textContent.trim();




            updateRoadInformation(selected);



        });


    });







    function updateRoadInformation(type){



        const info =
        document.querySelectorAll(".info b");



        if(type==="All Roads"){


            info[0].textContent="128";

            info[1].textContent="12";

            info[2].textContent="94";


        }



        else if(type==="Affected Roads"){


            info[0].textContent="12";

            info[1].textContent="12";

            info[2].textContent="0";


        }



        else if(type==="Available Routes"){


            info[0].textContent="94";

            info[1].textContent="0";

            info[2].textContent="94";


        }


    }









    // ==========================
    // ROAD CONDITION SELECT
    // ==========================


    const conditionSelect =
    document.querySelector("select");



    if(conditionSelect){


        conditionSelect.addEventListener(
        "change",
        ()=>{


            const value =
            conditionSelect.value;



            console.log(
                "Scenario condition:",
                value
            );



            updateCondition(value);


        });


    }






    function updateCondition(condition){



        const selectedRoute =
        document.querySelector(
        ".panel:last-child p"
        );



        if(!selectedRoute)
        return;



        if(condition==="Normal"){


            selectedRoute.textContent =
            "All routes are available.";


        }



        else if(condition==="Interrupted"){


            selectedRoute.textContent =
            "Some roads are blocked. Alternative routes required.";


        }



        else if(condition==="Under Clearing"){


            selectedRoute.textContent =
            "Road clearing operations are ongoing.";


        }



    }







    // ==========================
    // MAP READY CHECK
    // ==========================


    const map =
    document.getElementById("map");



    if(map){


        console.log(
        "GIS container ready. Waiting for map integration."
        );


    }






});