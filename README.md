# Eleksyon
Eleksyon is an online voting system where students of a university could vote through their devices withour going to the actual venue.

## Running it
Serve the folder (ES modules need http): `npx serve .` or `python3 -m http.server`, then open the page.

Demo accounts: voter `2026-0001` / `vote123`, officer `admin` / `admin123`.
Data lives in `js/store.js` and is saved in the browser's localStorage. Swap those functions for API calls when you add a backend.
