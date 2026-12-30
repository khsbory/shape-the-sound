# Shape the Sound

[Play Shape the Sound](https://khsbory.github.io/shape-the-sound/)

Quiet the tram without losing the guitar in a 3D street puzzle about shaping what people hear.

Choose **Start with sound** to hear the opening demonstration, or **Skip intro** to go straight to the level menu without starting sound. Try three glass-wall challenges: quiet the café, adapt when the tram moves, then protect the café and the bench together. In **Free explore**, move the glass, wooden wall, and canvas canopy and see how the street responds.

**Best on desktop.** Headphones recommended. Tested in desktop Chrome on Windows and macOS. A 390 × 844 Chrome touch emulation covered the opening, intro and first challenge; physical phones, other browsers and screen readers have not been tested.

Use the on-screen move and rotate buttons with a mouse or with Tab and Enter/Space. With the 3D view focused during a challenge, use **WASD** to move the glass, **←/→** to rotate, **V** to switch views, and **B** to compare with and without glass. The overhead noise map shows modeled tram levels, not measured sound pressure.

## Run locally

From the game source root, using Node.js 24 or newer:

```sh
npm ci
npm run build -- --base=./
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Open <http://127.0.0.1:4173/>. Serve the build over HTTP on localhost (or HTTPS); don't open `index.html` as a file. See `LICENSES.md` in the source for asset credits.

Run `node --test` from the source root for the automated tests. Leave `ASTRA_CAFE_OFF_REPORT` and `ASTRA_CAFE_ON_REPORT` unset unless you have both optional capture reports.

The game computes direct, reflected, and approximate diffracted paths. Playback combines their energy by frequency band and adds a short diffuse reverberant return, rather than playing each arrival separately. It is a game model, not a tool for noise-safety assessments.

The original project code is MIT-licensed; see [LICENSE](LICENSE). [Asset and third-party credits](LICENSES.md).

[Selected prompt summaries](PUBLIC-PROMPTS.md)
