# Third-Party Notices

The [MIT licence](LICENSE) covers the original HTML markup, CSS, JavaScript, shaders and Python scripts in this repository. It excludes the CV, portfolio text, images, fonts, datasets, simulation output and third-party material.

## Portfolio Content

I reserve all rights to [my CV](Krish-Mehta-CV.pdf), my portfolio text and my original artwork. The project covers are AI-generated illustrations. The [screenshots](docs/images/) show the site with its own content and the data described below. See the [site credits](https://krishvmehta.com/credits) for sources and methods.

## Fonts

The fonts in [`assets/fonts/`](assets/fonts/) use the SIL Open Font License 1.1. Keep the corresponding copyright and licence files with the fonts.

- [DM Sans](assets/fonts/DM-Sans-OFL.txt) © 2014 The DM Sans Project Authors.
- [Newsreader](assets/fonts/Newsreader-OFL.txt) © 2020 The Newsreader Project Authors.

## Elevation

The Matterhorn and Mount Healy terrain grids in `assets/elevation.js` and `assets/healy.js` use resampled [Copernicus GLO-30 data](https://registry.opendata.aws/copernicus-dem/). The [Copernicus WorldDEM-30 licence](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf) applies to the elevation data. Retain the following notices when redistributing the adapted terrain.

> Terrain produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA&#59; all rights reserved.
>
> The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.

## Mount Healy Data

### Soil

`assets/healy-soil.js` adapts [SoilGrids 2.0](https://docs.isric.org/globaldata/soilgrids/) from ISRIC, World Soil Information, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The [soil preparation script](scripts/prepare_soil.py) samples soil texture, derives field capacity and wilting point, and caps depth to bedrock from the [2017 SoilGrids archive](https://files.isric.org/soilgrids/former/2017-03-10/data/) at 2 m.

### Weather and Climate

NASA Langley Research Center’s [POWER project](https://power.larc.nasa.gov/docs/referencing/), funded by NASA’s Earth Science Division, supplied the [daily MERRA-2 weather](https://power.larc.nasa.gov/docs/services/api/temporal/daily/) aggregated into monthly values for 1981 through 2020 in `assets/healy.js` and the [cloud climatology](https://power.larc.nasa.gov/docs/services/api/temporal/climatology/) used by the forest model.

The World Bank’s [Climate Change Knowledge Portal (CCKP)](https://worldbank.github.io/climateknowledgeportal/docs/collections/cmip6-x0.25.html) supplied the 0.25° [NASA NEX-GDDP-CMIP6](https://doi.org/10.7917/OFSG3345) projections. I accessed them through the [CCKP registry on AWS](https://registry.opendata.aws/wbg-cckp/) on 21 December 2026. See the [World Bank dataset terms](https://data.worldbank.org/summary-terms-of-use) and [NASA archive terms](https://registry.opendata.aws/nex-gddp-cmip6/).

The [climate preparation script](scripts/prepare_climate.py) interpolates the monthly projections at four cell centres. `assets/healy-climate.js` stores five-model medians and standard deviations for 2021 through 2100. See [Thrasher et al. (2022)](https://doi.org/10.1038/s41597-022-01393-4) for the downscaling method.

The five [CMIP6 model runs](https://wcrp-cmip.github.io/CMIP6_CVs/docs/CMIP6_source_id_licenses.html) use member `r1i1p1f1` from ACCESS-CM2 (CSIRO-ARCCSS), CanESM5 (CCCma), EC-Earth3 (EC-Earth Consortium), MIROC6 (MIROC) and MPI-ESM1-2-LR (MPI-M, AWI, DKRZ, DWD). The CMIP6 registry lists the source data for all five models under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

### Forest Replay

`assets/healy-forest.js` contains simulated tree records for one hectare generated with [SIBBORK](https://doi.org/10.1016/j.ecolmodel.2015.09.016). The simulator is maintained separately. See the [Mount Healy guide](SIBBORK.md) for the model revision, inputs and processing steps.
