# Krish Mehta

Source for [krishvmehta.com](https://krishvmehta.com/). The site uses HTML, CSS and JavaScript with locally hosted fonts and terrain data. There are no third-party build dependencies.

## Preview

Open `index.html` directly, or run the production build with Node.js and serve the result at [localhost:8000](http://localhost:8000/).

```sh
node scripts/build.mjs
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

## Editing

- `index.html` contains the page text, experience and project details. The first three project articles appear under Selected work.
- `style.css` defines the responsive layout and both colour themes.
- `main.js` handles navigation, project dialogs, theme switching and the Zürich clock.
- `terrain.js` draws the interactive Matterhorn using `assets/elevation.js`. The static version is in `assets/contours.svg`.
- `credits.html` lists the sources and licences for the terrain, artwork and fonts.
- `Krish-Mehta-CV.pdf` is the public CV. Keep private contact details out of any replacement.

## Publishing

Push to `main` on GitHub to deploy. The [Vercel project](https://vercel.com/krishs-projects-cacf4ecf/krishvmehta-com/deployments) builds each push and assigns successful production deployments to [krishvmehta.com](https://krishvmehta.com/) and [www.krishvmehta.com](https://www.krishvmehta.com/). Other branches have automatic deployments disabled in `vercel.json`.

The build recreates `dist/` from root HTML, CSS and JavaScript, the public CV, `robots.txt`, `sitemap.xml` and supported files in `assets/`. Keep those files public-safe. For new file types, update the list in `scripts/build.mjs`. Edit the source files directly. Generated files in `dist/` stay out of Git.

If a build fails, the last successful deployment stays live. Check the Vercel build log, fix the issue and push again. To undo a published change, revert its commit on `main` and push the revert.
