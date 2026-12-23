# Personal Portfolio

[krishvmehta.com](https://krishvmehta.com/) hosts my portfolio, public CV, site credits and [Mount Healy demo](https://krishvmehta.com/sibbork). The pages use plain HTML, CSS and JavaScript. Fonts and terrain data load from [`assets/`](assets/).

## Preview

Open [`index.html`](index.html) directly or serve the public build at [localhost:8000](http://localhost:8000/). The build uses only Node.js built-ins.

```sh
node scripts/build.mjs
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

[`scripts/build.mjs`](scripts/build.mjs) checks local links and JavaScript syntax before copying the pages, styles, scripts, CV and public assets to `dist/`. Keep the original CV, private files and raw data caches outside the public build.

## Where to Edit

- [`index.html`](index.html) contains the introduction, projects, experience and contact details. The first three project articles appear under Selected work.
- [`style.css`](style.css) defines the responsive layout and both colour themes.
- [`main.js`](main.js) handles navigation, project dialogs, theme switching, email copying and the Zürich clock.
- [`terrain.js`](terrain.js) draws the Matterhorn from [`assets/elevation.js`](assets/elevation.js). [`assets/contours.svg`](assets/contours.svg) contains the static contours.
- [`credits.html`](credits.html) lists data sources, artwork credits and font licences.
- [`Krish-Mehta-CV.pdf`](Krish-Mehta-CV.pdf) is the public CV. Remove private contact details before replacing it.

## SIBBORK

The [Mount Healy demo](https://krishvmehta.com/sibbork) loads independently of the homepage. Edit [`sibbork.html`](sibbork.html), [`sibbork.css`](sibbork.css) and [`sibbork.js`](sibbork.js) for the interface. See [SIBBORK at Mount Healy](SIBBORK.md) for the terrain renderer, sampling methods, forest replay and dataset preparation.

## Checks

Run the explorer tests and build before publishing.

```sh
node --test scripts/healy.test.mjs
node scripts/build.mjs
```

Check both themes at desktop and phone widths. Open a project, rotate the Matterhorn and try the [explorer checks](SIBBORK.md#check-the-explorer).

Use `npx prettier@3.9.9 --check .` to check the hand-written JavaScript and configuration files. The [ignore rules](.prettierignore) exclude generated assets and build output.

## Publishing

Push to `main` to update [krishvmehta.com](https://krishvmehta.com/). [Vercel](https://vercel.com/krishs-projects-cacf4ecf/krishvmehta-personal-portfolio/deployments) runs the tests and publishes `dist/`. A failed build leaves the last successful deployment live. To undo a change, run `git revert` on the affected commit and push to `main`.

The [website repository](https://github.com/KrishMehta/krishvmehta.com) routes portfolio requests to this deployment and owns the domain, redirects, `robots.txt` and `sitemap.xml`. Update the sitemap there when adding an indexed page.
