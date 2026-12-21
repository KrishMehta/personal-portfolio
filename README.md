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
- `sibbork.html`, `sibbork.css` and `sibbork.js` define the [Mount Healy demo](https://krishvmehta.com/sibbork). Its 3D renderer and point selection live in `relief.js`. The demo loads independently of the homepage.
- `credits.html` lists the sources and licences for the terrain, artwork and fonts.
- `Krish-Mehta-CV.pdf` is the public CV. Keep private contact details out of any replacement.

## SIBBORK

Open the demo from the project cover or the SIBBORK description. Drag to rotate, pick a location, then switch between **Site centre** and **Per pixel**. Arrow keys rotate the map, Shift and the arrow keys move the sample, and Home resets the view. The URL tracks the layer, sample and climate choices. For example, [compare end-of-century temperatures in the valley](https://krishvmehta.com/sibbork?layer=temperature&point=valley&end=2100&scenario=ssp585).

The public example illustrates environmental inputs. It does not run the forest model. The map uses WebGL 2 when available and a software renderer otherwise. Both read the same local grid in `assets/healy.js`. See [data and methods](https://krishvmehta.com/credits#sibbork) for resolutions, aggregation, missing values and licences.

Run `node --test scripts/healy.test.mjs` to check the reference readings, climate periods and picking on the 3D surface. After visual changes, check the page at laptop and phone sizes, including dark mode.

To refresh the grid from public sources, run `python3 scripts/prepare_healy.py /path/to/external-cache` with NumPy, rasterio, pyproj and curl installed. The script reuses downloads in the supplied directory. Choose an empty directory outside the checkout for fresh downloads. Review changes to the site, source notes and reference readings before committing updated samples. Routine website builds use the checked-in grid and need no downloads or Python packages.

## Publishing

Push to `main` on GitHub to deploy. The [Vercel project](https://vercel.com/krishs-projects-cacf4ecf/krishvmehta-com/deployments) builds each push and assigns successful production deployments to [krishvmehta.com](https://krishvmehta.com/) and [www.krishvmehta.com](https://www.krishvmehta.com/). Other branches have automatic deployments disabled in `vercel.json`.

The build recreates `dist/` from root HTML, CSS and JavaScript, the public CV, `robots.txt`, `sitemap.xml` and supported files in `assets/`. Keep those files public-safe. For new file types, update the list in `scripts/build.mjs`. Edit the source files directly. Generated files in `dist/` stay out of Git.

If a build fails, the last successful deployment stays live. Check the Vercel build log, fix the issue and push again. To undo a published change, revert its commit on `main` and push the revert.
