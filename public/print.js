// opens the print window (where "Save as PDF" lives) once the fonts have loaded
addEventListener('load', () => { (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => setTimeout(() => print(), 300)); });
