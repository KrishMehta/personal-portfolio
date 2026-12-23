# Personal Portfolio

[krishvmehta.com](https://krishvmehta.com/) is my portfolio. Drag the Matterhorn to explore its contours, browse my projects or open the [Mount Healy explorer](https://krishvmehta.com/sibbork) to compare climate projections and replay a SIBBORK forest simulation.

[![Portfolio homepage with an interactive contour map of the Matterhorn](docs/images/portfolio.png)](https://krishvmehta.com/)

## Preview

Open [`index.html`](index.html) directly or run these commands with Node.js 24 and Python 3 to serve the built site at [127.0.0.1:8000](http://127.0.0.1:8000/). The pages use plain HTML, CSS and JavaScript. All fonts and data are included in [`assets/`](assets/).

```sh
node scripts/build.mjs
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

[`scripts/build.mjs`](scripts/build.mjs) checks local links and JavaScript syntax before copying the pages, styles, scripts, public CV and assets to `dist/`. The build and tests use only Node.js built-ins.

## Where to Edit

- [`index.html`](index.html) contains the introduction, projects, experience and contact details. The first three project articles appear under Selected work.
- [`style.css`](style.css) defines the responsive layout and both colour themes.
- [`main.js`](main.js) handles navigation, project dialogs, theme switching, email copying and the Zürich clock.
- [`terrain.js`](terrain.js) draws the Matterhorn from [`assets/elevation.js`](assets/elevation.js). [`assets/contours.svg`](assets/contours.svg) contains the static contours.
- [`credits.html`](credits.html) lists data sources, artwork credits and font licences.
- [`Krish-Mehta-CV.pdf`](Krish-Mehta-CV.pdf) is the public CV. Remove private contact details before replacing it.

## SIBBORK

Compare site-centre and per-pixel readings for [July 2050](https://krishvmehta.com/sibbork?layer=climate&point=valley&year=2050&month=7&scenario=ssp585&adjust=1) or follow one hectare of [valley forest](https://krishvmehta.com/sibbork?layer=forest&year=2050&scenario=ssp585) from 1981 to 2100.

![Projected July 2050 temperatures on Mount Healy with the valley selected](docs/images/mount-healy.png)

The explorer runs from precomputed data. You only need access to the private `above-sibbork` repository to regenerate the complete datasets. See [SIBBORK at Mount Healy](SIBBORK.md) for the terrain renderer, sampling methods, forest replay and data preparation.

## Checks

Run the explorer tests and build locally. [GitHub Actions](.github/workflows/check.yml) runs both checks and verifies Python syntax on pull requests and pushes to `main`.

```sh
node --test scripts/healy.test.mjs
node scripts/build.mjs
```

Check both themes at desktop and phone widths. Open a project, rotate the Matterhorn and try the [explorer checks](SIBBORK.md#check-the-explorer).

Use `npx prettier@3.9.9 --check .` to check the hand-written JavaScript and configuration files. The [ignore rules](.prettierignore) exclude generated assets and build output.

## Publishing

Push to `main` to update [krishvmehta.com](https://krishvmehta.com/). Vercel runs the tests and publishes `dist/` as configured in [`vercel.json`](vercel.json). A failed build leaves the last successful deployment live. To undo a change, run `git revert` on the affected commit and push to `main`.

A separate project manages the domain, redirects, `robots.txt` and `sitemap.xml`. Update the sitemap there when adding an indexed page.

## Licence

The [MIT licence](LICENSE) covers my original code. I reserve all rights to my CV, portfolio text and original artwork. See [Third-Party Notices](THIRD_PARTY_NOTICES.md) for the scope of the licence and the terms for fonts, images and data.
