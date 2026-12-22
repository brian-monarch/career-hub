import assert from "node:assert/strict";
import { test } from "node:test";
import { groupCompanies, isSorted, matchesPlace, readPlaces, UNSORTED, writePlaces } from "../shared/watchlist.ts";

test("groups follow the display order, skip empty groups and put unsorted companies first", () => {
  const groups = groupCompanies([
    { name: "A", segment: "Data & Analytics" },
    { name: "B", segment: null },
    { name: "C", segment: "Retail & E-commerce" },
    { name: "D", segment: "Data & Analytics" },
    { name: "E", segment: "A group that no longer exists" },
  ]);
  assert.deepEqual(
    groups.map((g) => [g.name, g.companies.map((c) => c.name).join("")]),
    [[UNSORTED, "BE"], ["Retail & E-commerce", "C"], ["Data & Analytics", "AD"]],
  );
});

test("places survive a save and a read", () => {
  for (const local of [true, false]) for (const remote of [true, false]) assert.deepEqual(readPlaces(writePlaces({ local, remote })), { local, remote });
  assert.equal(readPlaces(null), null);
});

test("place filters keep only companies with that tag", () => {
  assert.ok(matchesPlace("local,remote", "remote"));
  assert.ok(!matchesPlace("elsewhere", "local"));
  assert.ok(!matchesPlace(null, "remote"));
  assert.ok(matchesPlace(null, "all"));
});

test("a company is sorted once it has a known group and its location was checked", () => {
  assert.ok(isSorted({ segment: "Other", location_policy: "elsewhere" }));
  assert.ok(!isSorted({ segment: "Other", location_policy: null }));
  assert.ok(!isSorted({ segment: null, location_policy: "remote" }));
});
