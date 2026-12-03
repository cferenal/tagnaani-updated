// NOAA WPC heat index equation, in Fahrenheit before conversion.
export function heatEstimate(tempC, humidity) {
  if (!Number.isFinite(tempC) || !Number.isFinite(humidity) || humidity < 0 || humidity > 100) return null;
  const t = (tempC * 9) / 5 + 32;
  const r = humidity;
  const simple = 0.5 * (t + 61 + (t - 68) * 1.2 + r * 0.094);
  const initial = (simple + t) / 2;
  if (initial < 80) return { value: ((initial - 32) * 5) / 9, method: "NWS simple estimate" };
  let hi =
    -42.379 +
    2.04901523 * t +
    10.14333127 * r -
    0.22475541 * t * r -
    0.00683783 * t * t -
    0.05481717 * r * r +
    0.00122874 * t * t * r +
    0.00085282 * t * r * r -
    0.00000199 * t * t * r * r;
  if (r < 13 && t >= 80 && t <= 112) hi -= ((13 - r) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17);
  if (r > 85 && t >= 80 && t <= 87) hi += ((r - 85) / 10) * ((87 - t) / 5);
  return { value: ((hi - 32) * 5) / 9, method: "Rothfusz regression" };
}

export function heatIndex(tempC, humidity) {
  const estimate = heatEstimate(tempC, humidity);
  return estimate ? Math.round(estimate.value) : null;
}
