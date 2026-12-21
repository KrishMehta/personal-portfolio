# Krish Mehta

Source for [krishvmehta.com](https://krishvmehta.com/). The site uses HTML, CSS and JavaScript with locally hosted fonts and terrain data. No build step or dependencies are required.

## Preview

Open `index.html` directly, or run this command from the repository root and visit [localhost:8000](http://localhost:8000/).

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

## Editing

- `index.html` contains the page text, experience and project details. The first three project articles appear under Selected work.
- `style.css` defines the responsive layout and both colour themes.
- `main.js` handles navigation, project dialogs, theme switching and the Zürich clock.
- `terrain.js` draws the interactive Matterhorn using `assets/elevation.js`. The static version is in `assets/contours.svg`.
- `credits.html` lists the sources and licences for the terrain, artwork and fonts.
- `Krish-Mehta-CV.pdf` is the public CV. Keep private contact details out of any replacement.

## Publishing

ChatGPT Sites hosts the live portfolio. A push to GitHub saves a revision here. Publish site changes separately through the existing Sites project to keep both custom domains connected.
