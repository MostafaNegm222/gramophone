# Hosted demo (static)

The demo build has no server: the four demo tracks ship as files in `public/media/`,
and anything the visitor uploads is kept in the browser's IndexedDB. Nothing is sent anywhere.

    npm run build:static          # ng build + marks the bundle as static
    npx serve dist/gramophone/browser   # or any static file server

Vercel: `vercel.json` is set up for it (build command, output dir, media caching).

    npx vercel --prod

The Express + SQLite build is unchanged and is still the local one:

    npm install && npm run build && node server/src/index.js   # http://localhost:4000
