# Gramophone

Live demo: https://gramophone-rho.vercel.app

A 3D gramophone you can actually play records on. The library is a shelf of record sleeves; click a sleeve, it lifts off the shelf and opens, the record slides out and flies onto the platter, and the music starts.

Built with Angular 22 and three.js. Every texture — wood, felt, brass, the record labels, the sleeve art — is drawn procedurally at runtime, so the repo ships no image assets beyond a favicon and the demo audio.

## What it does

- **3D record library.** Sleeves stand packed on a shelf with their titles on the spine. Click one to play it.
- **The swap.** The sleeve lifts, opens, the record comes out and travels to the platter, the sleeve closes and goes back into its slot. On pause the record stops spinning and the sound rings fade out of the horn.
- **Transport.** Previous, start, pause, stop, next. Seek and volume sliders. The horn throws rings that follow the actual audio level through a WebAudio analyser.
- **Playback modes.** Loop the whole library (default), repeat the current record, or shuffle.
- **Library management.** Upload your own audio, rename any record, delete any record. Changes are kept in the browser.
- **Keyboard control.** Space plays and pauses, arrows skip and change volume, and the rest of the player has keys too — press `K` in the page for the full list.

## Two ways to run it

### Static build (the hosted demo)

No server at all: the four demo tracks ship as files, and anything a visitor uploads is kept in the browser's IndexedDB. Nothing leaves the machine.

```bash
npm install
npm run build:static
npx serve dist/gramophone/browser
```

### Local build with a real backend

Express 5 with SQLite (Node's built-in `node:sqlite`), file uploads and range-request streaming.

```bash
npm install
npm run build
node server/src/index.js      # http://localhost:4000
```

## Layout

```
src/app/scene/gramophone-scene.ts   the machine, the shelf, and every transition
src/app/scene/textures.ts           procedural canvas textures
src/app/app.ts|html|css             audio, transport, library UI, keyboard map
src/app/library.ts                  storage: API server, or static files + IndexedDB
server/src/index.js                 Express API: list, upload, stream, rename, delete
public/media/                       the four demo tracks
```

## Notes

- Audio playback starts on a user gesture, so browsers may block the very first play; pressing start again clears it.
- The static build keeps library changes per browser (localStorage for demo records, IndexedDB for uploads). Clearing site data restores the four demo records.
