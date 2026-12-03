import postalLocalities from "./ph-postal-localities.json" with { type: "json" };
import land from "./philippines-land.json" with { type: "json" };
import { MINDANAO_LOCATIONS, MINDANAO_POSTAL_CODES } from "./farmData.js";

function insideRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i];
    const [bx, by] = ring[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

// Natural Earth 1:50m Philippine land boundary via world-atlas, public domain.
export function isPhilippineLand(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) &&
    land.some(([outer, ...holes]) => insideRing(lon, lat, outer) &&
      !holes.some((hole) => insideRing(lon, lat, hole)));
}

export function savedLocation(profile) {
  if (!profile?.city) return null;
  const existing = MINDANAO_LOCATIONS.find(({ name }) => name === profile.city);
  const lat = profile.latitude ?? existing?.lat;
  const lon = profile.longitude ?? existing?.lon;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  return { name: profile.city, province: profile.province, region: profile.region, lat, lon };
}

// Postal coordinates from GeoNames PH (CC BY 4.0). See PH-POSTAL-SOURCES.txt.
const normalizeName = (text) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "")
  .toLowerCase().trim().replace(/ city$/, "");
const namedPlaces = new Map();
const locationsByZip = new Map();

for (const [zip, rows] of Object.entries(postalLocalities)) {
  const curated = MINDANAO_LOCATIONS.find(place => place.name === MINDANAO_POSTAL_CODES[zip]);
  const options = rows.map(([name, province, latitudeOrReason, lon]) => {
    if (typeof latitudeOrReason === "string") return { name, province, postalIssue: latitudeOrReason };
    return curated && rows.length === 1 ? curated : { name, province, region: "", lat: latitudeOrReason, lon };
  });
  locationsByZip.set(zip, options);
  for (const place of options) {
    if (place.postalIssue) continue;
    const key = normalizeName(place.name);
    const locations = namedPlaces.get(key) || [];
    if (!locations.some(item => item.province === place.province && item.lat === place.lat && item.lon === place.lon)) {
      locations.push(place);
      namedPlaces.set(key, locations);
    }
  }
}

export function localLocations(query) {
  const q = query.trim().toLowerCase();
  if (/^\d{4}$/.test(q)) return locationsByZip.get(q) || [];
  return MINDANAO_LOCATIONS.filter(place =>
    [place.name, place.province, place.region].some(label => label.toLowerCase().includes(q)));
}

export function isSavedPostalPoint({ name, lat, lon } = {}) {
  return typeof name === "string" && Boolean(namedPlaces.get(normalizeName(name))?.some(
    place => place.lat === lat && place.lon === lon));
}

export async function lookupLocations(query, signal) {
  const term = query.trim();
  if (/^\d{4}$/.test(term)) return localLocations(term);
  const terms = term.split(",").map(part => part.trim()).filter(Boolean);
  const exact = namedPlaces.get(normalizeName(terms[0] || "")) || [];
  const matched = terms.length === 2
    ? exact.filter(place => normalizeName(place.province) === normalizeName(terms[1])) : exact;
  if (matched.length && terms.length <= 2) return matched;
  const postal = term.match(/\b\d{4}\b/)?.[0];
  const attempts = [...new Set([term, postal, ...terms].filter(Boolean))];
  for (const name of attempts) {
    const options = await lookupLocationsByTown(name, signal);
    if (options.length) return options;
  }
  return [];
}

export async function lookupLocationsByTown(name, signal) {
  const params = new URLSearchParams({ name, count: "12", language: "en", countryCode: "PH" });
  const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { signal });
  if (!response.ok) throw new Error("Location search is unavailable.");
  const { results = [] } = await response.json();
  return results.filter((item) => item.country_code === "PH" &&
    (!/^\d{4}$/.test(name) || item.postcodes?.includes(name)) &&
    Number.isFinite(item.latitude) && Number.isFinite(item.longitude))
    .map((item) => ({
      name: item.name, province: item.admin2, region: item.admin1,
      lat: item.latitude, lon: item.longitude,
    }));
}
