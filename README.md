# Rootzone

Seven days of water, before you open the tap. A root-zone soil moisture forecast for Indian districts, and the irrigation depth that keeps a field above its stress threshold.

Live: https://aditya2375.github.io/rootzone/

## What it does

Pick a district and set a stress threshold. Rootzone returns:

- **Today's moisture** in the top 7 cm, from the Open-Meteo ERA5-Land grid.
- **A seven-day forecast** of that moisture, with the week's rain and reference evapotranspiration.
- **The day and depth to irrigate**: the first day the forecast drops below your threshold, and the millimetres needed to lift the top 70 mm of soil back to field capacity.
- **Every number behind it**: rain, ET₀, temperature and forecast moisture for each of the seven days.

Live weather comes from Open-Meteo at page load. If the service is unreachable, the page falls back to a bundled 120-day snapshot for that district and says so.

## How it works

- **Data.** Open-Meteo ERA5-Land daily series, 2019 to December 2026: soil moisture at 0–7 cm and 7–28 cm, FAO-56 reference evapotranspiration, precipitation and mean temperature. Seventeen districts across ten Indian states.
- **Model.** One gradient-boosted regressor per day ahead (1–7), 120 trees each, on fourteen inputs: today's moisture at two depths, today's rain, ET₀ and temperature, cumulative forecast rain and ET₀ over the horizon, mean forecast temperature, the moisture gradient between layers, days since meaningful rain, season, latitude and the horizon itself.
- **Serving.** Trees are exported to JSON and re-implemented in the browser, so the forecast on the page is the trained model's own output. Parity against scikit-learn is 1e-8 on held-out rows.
- **Advice.** Irrigation depth is arithmetic, not a model: millimetres to lift the top 70 mm from the forecast value to field capacity (0.30 m³/m³).

## Results (held-out districts)

Trained on ten districts, tested on four the model never saw: Patna, Pune, Raipur, Rajkot. 80,472 daily rows.

| Day ahead | Rootzone RMSE | Persistence | FAO-56 bucket | Linear |
| --- | --- | --- | --- | --- |
| 1 | 0.0174 | 0.0210 | 0.0291 | 0.0265 |
| 3 | 0.0259 | 0.0426 | 0.0410 | 0.0348 |
| 5 | 0.0312 | 0.0548 | 0.0501 | 0.0427 |
| 7 | 0.0357 | 0.0631 | 0.0583 | 0.0501 |

Error is volumetric water content (m³/m³). Persistence is "the soil stays as wet as it is today"; the FAO-56 bucket is a standard single-layer water balance. The model beats both at every horizon, and the margin widens with distance.

## Limitations

- Topsoil only, 0–7 cm. Not a root-zone water balance for a deep-rooted crop.
- ERA5-Land is a ~9 km reanalysis grid, not a soil probe in the field.
- No soil texture, crop coefficient or irrigation method; the threshold stands in for all three.
- Horizon features use forecast weather; in training those were observations, so live skill will sit below the table.
- A scheduling aid, not an irrigation order.

## Running it

Static site, no build step:

```
python3 -m http.server 8000
```

Rebuild the data and model (needs `numpy`, `scikit-learn`):

```
python3 pipeline/fetch_data.py     # daily series per district from Open-Meteo
python3 pipeline/train.py          # fit, score, export model.json
python3 pipeline/pack.py           # model.json -> site/data/model.js
```

## Data credits

Weather and soil moisture: Open-Meteo ERA5-Land, CC BY 4.0.

MIT licensed.
