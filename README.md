# SRS Public School Website

Responsive static school website inspired by the structure of a traditional school site, with original branding and content for SRS Public School.

## Run Locally

Open `index.html` directly in a browser, or run the included local server:

```powershell
node server.mjs
```

Then visit `http://localhost:5173`.

## Files

- `index.html` - page content and semantic structure
- `styles.css` - responsive UI, layout, cards, forms and mobile menu styles
- `script.js` - mobile navigation, demo form alerts, counters and active navigation

## Hand Tracking Projects

Webcam se haath pakadne wale do alag projects. Dono static hain, school website ki files (`index.html`, `styles.css`, `script.js`) ko inse koi farq nahi padta.

| Project | Folder | Kya karta hai |
| --- | --- | --- |
| Haath se 3D | `hand-3d/` | SRS Public School ka 3D sikka (aur 6 aur shapes) haath se control hota hai |
| Haath ka 2D Animation | `hand-animation/` | 2D particles: bikherna, kheenchna, hawa mein drawing, rang badalna, energy line |

### Run Locally

```powershell
node server.mjs
```

Phir browser mein kholo (aakhir ka `/` zaroor lagao, warna CSS/JS nahi milenge):

- `http://localhost:5173/hand-3d/`
- `http://localhost:5173/hand-animation/`

**Camera Start** dabao aur permission allow karo. Camera ke liye `https` ya `localhost` zaroori hai (GitHub Pages par ye apne aap milta hai). Camera ke bina test karna ho to **Mouse Mode** dabao.

### Gestures

| Gesture | `hand-3d` | `hand-animation` |
| --- | --- | --- |
| Ek haath | Object hatheli ke saath chalta aur ghoomta hai, paas = bada, door = chhota | Khula haath particles bikherta hai |
| Mutthi | Agla shape (logo, icosahedron, cube, sphere, torus knot, octahedron, torus), 800 ms cooldown | Particles mutthi ki taraf kheenchte hain |
| Pinch | Rang badalta rahta hai (logo ka kinara bhi) | Hawa mein drawing |
| Ek ungli | - | Rang badalta hai |
| Do haath | Object dono ke beech, doori se size, line ke angle se rotation | Dono ke beech energy line |
| Haath nahi | Object dheere ghoomta hai | Particles dheere behte hain |

Ungli "khuli" tab maani jaati hai jab tip, wrist se pip ke 1.05 guna se zyada door ho. Pinch tab jab `dist(4, 8) < 0.35 * dist(0, 9)`.

### Libraries (versions pinned, jsDelivr CDN)

- Three.js `0.160.0` (sirf `hand-3d`)
- MediaPipe Hands `0.4.1675469240`

### GitHub Pages Deploy

`.github/workflows/pages.yml` har `main` push par (ya manually `workflow_dispatch` se, sirf `main` branch par) site deploy karta hai.

Ek baar repo **Settings -> Pages -> Source = "GitHub Actions"** set karna zaroori hai. `github-pages` environment sirf `main` branch se deploy allow karta hai, isliye changes Pull Request se `main` mein merge karo.

Live links:

- https://srs1527m-oss.github.io/srs-public-school/hand-3d/
- https://srs1527m-oss.github.io/srs-public-school/hand-animation/
