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

test("every saved ZIP is available to the web picker with networking disabled", async (t) => {
  const { default: directory } = await import("../src/lib/ph-postal-localities.json", { with: { type: "json" } });
  const network = t.mock.method(globalThis, "fetch", () => { throw Error("offline"); });
  assert.equal(Object.keys(directory).length, 2217);
  for (const [zip, rows] of Object.entries(directory)) {
    assert.match(zip, /^\d{4}$/);
    const options = await lookupLocations(zip);
    assert.ok(options.length > 0, zip);
    assert.equal(options.length, rows.length, zip);
    for (const place of options) {
      assert.ok(place.name, zip);
      if (place.postalIssue) assert.ok(["mailing", "unlocated"].includes(place.postalIssue));
      else assert.ok(Number.isFinite(place.lat) && Number.isFinite(place.lon), zip);
    }
  }
  assert.equal((await lookupLocations("0702"))[0].postalIssue, "mailing");
  assert.equal((await lookupLocations("2900"))[0].province, "Ilocos Norte");
  assert.equal((await lookupLocations("6000"))[0].name, "Cebu City");
  assert.deepEqual(await lookupLocations("9999"), []);
  assert.equal(network.mock.callCount(), 0);
});
