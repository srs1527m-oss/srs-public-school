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

## Hand Animation (Camera Project)

`hand-animation/` folder mein webcam + MediaPipe Hands se haath ke gestures par chalne wali animation hai.

```bash
node server.mjs
```

Phir `http://localhost:5173/hand-animation/` kholein aur **Camera Start** dabayein (internet chahiye, MediaPipe CDN se load hota hai).

## Hand 3D (Three.js)

`hand-3d/` mein 3D object haath se control hota hai (position, size, rotation, shape badalna). Kholein: `http://localhost:5173/hand-3d/`
