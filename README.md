# Ahmedabad Off-Road 4x4 🚙

A complete, **mobile-first 3D off-road driving simulator** set in Ahmedabad, built with
**HTML5 + CSS3 + Vanilla JavaScript + [Three.js](https://threejs.org/)** (ES module via
jsDelivr CDN importmap). Zero build step — it runs directly from static files, perfect
for **GitHub Pages**.

## ▶️ Play

Open the GitHub Pages URL on your phone, rotate to **landscape**, and tap **START ENGINE**.

> **Enable GitHub Pages (one time):** Repo **Settings → Pages → Build and deployment →
> Source: Deploy from a branch → Branch: `main` / `/ (root)` → Save.**
> The game then goes live at `https://<username>.github.io/ahmedabad-offroad-4x4/`

You can also use **Add to Home Screen** in your mobile browser — the included
`manifest.json` makes it installable like an app (fullscreen, landscape).

## 🗺️ The Map

- **Sabarmati Riverfront & dry riverbed** — asphalt promenades beside a sandy/muddy
  riverbed track with high-drag mud pits and a water strip
- **Atal Bridge** — colourful low-poly truss bridge landmark crossing the river
  (drive under it for Checkpoint 2!)
- **SG Highway** and **SP Ring Road** — connected road loops with English/Gujarati
  signboards (Riverfront / રિવરફ્રન્ટ, SG Highway / એસ.જી. હાઇવે, SP Ring Road, Bopal Off-Road / બોપલ)
- **Bopal dirt hills** — bumpy ramps, slopes and mud pits
- **Real-depth asphalt** — procedural colour + normal + roughness maps repeated
  along every road: cracks, worn lane paint, dark tyre marks and wet patches
  with low roughness that catch the light, plus scattered road decals so the
  texture repetition stays hidden
- **HDR lighting presets ☀️/🌅/🌧️** — ACES filmic tone mapping + PMREM environment
  (1K HDRI with procedural HDR sky fallback) and PBR materials: glossy clearcoat SUV
  paint, reflective river/mud puddles, semi-metallic Atal Bridge steel
  - ☀️ **Ahmedabad Noon** — bright daylight, exposure 1.15
  - 🌅 **Riverfront Sunset** — golden-hour light, exposure 1.05
  - 🌧️ **Monsoon Overcast** — rain, wet reflective roads, glowing headlights, exposure 0.85

## 🎮 Gameplay

- Custom low-poly **"Amdavad 4x4"** SUV: rotating + steering wheels, suspension bounce,
  working headlights, dust/mud tire particles, blob shadows (no heavy shadow maps)
- Arcade off-road physics with different grip per surface:
  **Asphalt** (fast) • **Sand/Dirt** (drift) • **Mud** (very slow unless 4WD is on)
- **2WD / 4WD toggle** — extra torque and mud traction
- **Winch 🪝** — pulls you back to the nearest road if stuck or flipped
- **3 cameras** — Chase, Bonnet, Top-Down
- **10 glowing checkpoints** across the Riverfront, mud pits and Bopal hills,
  with a live mission counter, timer, minimap and finish screen — plus free roam

## 📱 Controls

| Action | Touch | Keyboard |
|---|---|---|
| Steer | ◀ ▶ buttons (left) | `A`/`D` or `←`/`→` |
| Gas | GAS button | `W` or `↑` |
| Brake / Reverse | BRAKE button | `S`, `↓` or `Space` |
| 4WD | 4WD button | `F` |
| Winch | 🪝 button | `R` |
| Camera | 📷 button | `C` |
| Lighting presets | ☀️/🌅/🌧️ button | `M` or `L` |
| Headlights | 💡 button | `H` |

Multi-touch is supported (steer + gas together), with no browser zoom/scroll.
Engine sound is synthesized with the **Web Audio API** — no audio files needed.

## 📁 Project Structure

```
index.html      # page, HUD, touch controls, importmap
style.css       # mobile-first landscape UI
game.js         # Three.js scene, map, physics, audio, minimap
manifest.json   # PWA "Add to Home Screen"
icon.svg        # app icon
README.md
```

## ⚡ Performance

Low-poly geometry, distance fog, blob shadows, capped pixel ratio, pooled particles
and a single vertex-coloured terrain mesh keep it smooth (60 FPS target) on phones.

## 🛠️ Run Locally

Any static server works, e.g.:

```bash
npx serve .
# or
python3 -m http.server 8000
```

Then open `http://localhost:8000` (a server is needed because ES modules
don't load from `file://`).

## Custom car model (.glb)

Provide a `.glb` car model and it can replace the procedural player car:
place it in the repo root as `car.glb` and set `CUSTOM_CAR_MODEL = 'car.glb'`
in `game.js`, or open the game with `?car=<model-url>`. The model is
scaled to ~4.9 m, grounded on its tyres, and keeps the contact shadows
and headlight beam.
