// Content Security Policy der App – die einzige Liste der Orte, mit denen die App sprechen darf.
//
// Der Browser setzt sie durch: Selbst wenn der Code der App einen anderen Server erreichen wollte,
// würde die Anfrage abgewiesen, bevor sie den Browser verlässt. Anders als «PDF einfügen» braucht
// diese App keine Modelle: connect-src erlaubt nur die eigene Website (App-Update), sonst nichts.
//
// - frame-src blob: die Aktenseite wird im PDF-Viewer des Browsers gezeigt (iframe mit blob-URL)
// - worker-src: der pdf.js-Worker (Seitenzahl prüfen) kommt aus /vendor
//
// Verwendet von vite.config.js (als <meta> in index.html). firebase.json schickt dieselbe Regel
// als HTTP-Header; tests/config.test.js sorgt dafür, dass die beiden nie auseinanderlaufen.
export const CSP = [
    "default-src 'self'",
    "script-src 'self'",
    "worker-src 'self'",
    "connect-src 'self' https://onlinekommentar.ch https://glossagens.ch",
    "frame-src blob:",
    "img-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
].join('; ');
