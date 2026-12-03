import assert from "node:assert/strict";
import test from "node:test";
import { isPhilippineLand, localLocations, lookupLocations, savedLocation } from "../src/lib/locations.js";

test("farm setup finds a bundled Philippine ZIP without a network request", () => {
  assert.deepEqual(localLocations(" 9200 ").map(({ name }) => name), ["Iligan City"]);
  assert.equal(localLocations("9999").length, 0);
});

test("manual coordinates accept Philippine land and reject foreign or offshore points", () => {
  assert.ok(isPhilippineLand(8.228, 124.2452));
  assert.ok(isPhilippineLand(14.5995, 120.9842));
  assert.equal(isPhilippineLand(21.03, 105.85), false);
  assert.equal(isPhilippineLand(12, 118), false);
  assert.equal(isPhilippineLand(undefined, 124.2452), false);
});

test("an existing farm keeps its actual coordinates when reopened", () => {
  const profile = { city: "Manila", latitude: 14.5995, longitude: 120.9842 };
  assert.equal(savedLocation(profile).lat, profile.latitude);
  assert.equal(savedLocation(profile).lon, profile.longitude);
  assert.equal(savedLocation({ city: "Iligan City" }).lon, 124.2452);
});

test("farm setup resolves Tangub ZIP offline", async (t) => {
  const network = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected network lookup"));
  const [place] = await lookupLocations(" 7214 ");
  assert.equal(place.name, "Tangub City");
  assert.equal(place.province, "Misamis Occidental");
  assert.equal(network.mock.callCount(), 0);
});

test("a ZIP missing from online postal search resolves by town and province", async (t) => {
  const result = { name: "Laoag", country_code: "PH", latitude: 18.2, longitude: 120.6 };
  t.mock.method(globalThis, "fetch", async (url) => {
    const name = new URL(url).searchParams.get("name");
    const results = name === "Laoag City" ? ["Ilocos Sur", "Ilocos Norte"].map(admin2 => ({ ...result, admin2 })) : [];
    return Response.json({ results });
  });
  assert.deepEqual((await lookupLocations("2900")).map(place => place.province), ["Ilocos Norte"]);
});
