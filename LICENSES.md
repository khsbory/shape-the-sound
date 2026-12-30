# Licenses and credits

The original project code is under the MIT License in [LICENSE](LICENSE). That grant does not replace the terms for third-party code or the CC0 1.0 status of the three recordings below.

## Audio

The game ships three edited mono 48 kHz PCM16 WAV loops. The recordings below were made available on Freesound under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The game plays the bundled loops; the links are source credits.

- **Tram** (`public/sfx/tram.wav`): Moiku, [Trams in melbourne.wav](https://freesound.org/people/Moiku/sounds/361055/) (Freesound 361055). Two excerpts (2.2–15.0 s and 26.5–40.7 s) were combined, omitting the opening bell. Both joins use 2.25-second raised-cosine crossfades. A narrow cut at 97 Hz and loudness normalization were applied to the 22.5-second loop.
- **Guitar** (`public/sfx/guitar.wav`): ceottaki, [Acoustic Guitar Fingering in D at 80bpm loopable](https://freesound.org/people/ceottaki/sounds/615550/) (Freesound 615550). The first approximately 20.97 seconds were adapted into a loop with a 3 ms crossfade and no additional gain adjustment.
- **Fountain** (`public/sfx/fountain.wav`): luisabal, [Water fountain.wav](https://freesound.org/people/luisabal/sounds/663691/) (Freesound 663691). The 12–30 s excerpt was looped with a 1.1-second crossfade and a fixed −1.94 dB gain adjustment, yielding a 16.9-second loop.

## Software

- **Three.js 0.188.0** — MIT; runtime 3D library. See `node_modules/three/LICENSE` for its copyright and permission notice.
- **Vite 8.4.6** — MIT; build and local preview tool. The bundle includes Vite’s preload helper and the Rolldown modulepreload polyfill. See the bundled notices below.

Third-party code retains its own license terms. See [THIRD-PARTY-NOTICES.txt](public/THIRD-PARTY-NOTICES.txt) for notices covering bundled code; the static build includes that file at its root.
