// Links auf eine Belegstelle (#akte=…&b=…) öffnen: beim Start, wenn sich der Hash ändert, und wenn
// die installierte App einen Link übernimmt (launch_handler "focus-existing" im Manifest: Ein
// Klick in Word landet im schon offenen App-Fenster, ohne Neuladen).

import { parseBelegLink } from './namen.js';
import { showLink } from './belegViewer.js';

let last = '';

function handle(url) {
    const link = parseBelegLink(url);
    if (!link) return;
    last = new URL(url, window.location.href).hash;
    showLink(link);
}

/** Erst aufrufen, wenn die Akten geladen sind. */
export function initLinks() {
    const initial = window.location.href;
    let first = true;
    handle(initial);
    window.addEventListener('hashchange', () => {
        // Derselbe Link nochmals (z. B. nach Schliessen) kommt über launchQueue, nicht hierher
        if (window.location.hash !== last) handle(window.location.href);
    });
    window.launchQueue?.setConsumer(params => {
        // Ein Start der App mit Link meldet denselben Link nochmals: schon oben geöffnet
        const repeat = first && params.targetURL === initial;
        first = false;
        if (params.targetURL && !repeat) handle(params.targetURL);
    });
}
