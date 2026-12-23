// The site's own visual recipe, written by the design stage and owned by the
// site's engineer from then on. PageRenderer links it in every page's <head>.
// The page's geometry is the platform's layout kit (app/frame.css); the site's
// look is this recipe and the styles its engineer writes. Rules that fetch,
// execute or cover the page are not allowed in it.
export const recipeStyles: string = ":root{--background:#EFF2EE;--surface:#FFFFFF;--text:#1C2B27;--accent:#A93226;--accent-hover:#8F241D;--ink-secondary:#1E4038;--line:#D8DED9;--well:#E6EBE6;--tick-green:#1E6E4F;--tick-amber:#8A5A00;--radius-workbench:14px;--radius-control:10px;--radius-tick:4px;--font-heading:'Newsreader',Georgia,'Times New Roman',serif;--font-body:'Figtree','Segoe UI',Arial,sans-serif;}html{background:var(--background);color:var(--text);font-family:var(--font-body);}h1,h2,h3{font-family:var(--font-heading);font-weight:600;letter-spacing:-0.01em;}a{color:var(--ink-secondary);}";
