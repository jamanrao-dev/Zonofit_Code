const test = require("node:test");
const assert = require("node:assert/strict");

const {
  parseGymSuggestion,
  formatSuggestionContact,
  suggestionInboxMessage,
} = require("../dist/lib/gymSuggestions.js");

test("accepts valid gym suggestion and formats phone/instagram contacts", () => {
  const withPhone = parseGymSuggestion({
    gymName: "Gold's Gym & Fitness",
    area: "Jaipur, Vaishali Nagar",
    name: "Riya",
    contact: "+91 98765 43210",
    consent: true,
  });
  assert.equal(withPhone.ok, true);
  assert.deepEqual(withPhone.suggestion, {
    gymName: "Gold's Gym & Fitness",
    area: "Jaipur, Vaishali Nagar",
    name: "Riya",
    contact: "Phone +919876543210",
  });

  const withInsta = parseGymSuggestion({
    gymName: "Iron Paradise",
    area: "Delhi",
    name: "",
    contact: "@riya.fit",
    consent: true,
  });
  assert.equal(withInsta.ok, true);
  assert.equal(withInsta.suggestion.contact, "Instagram riya.fit");
  assert.equal(formatSuggestionContact(""), "");
});

test("rejects missing consent, short values, and script/formula payloads", () => {
  assert.equal(
    parseGymSuggestion({ gymName: "Gold Gym", area: "Jaipur", consent: false }).ok,
    false
  );
  assert.equal(
    parseGymSuggestion({ gymName: "A", area: "Jaipur", consent: true }).ok,
    false
  );
  assert.equal(
    parseGymSuggestion({ gymName: "<script>alert(1)</script>", area: "Jaipur", consent: true }).ok,
    false
  );
  assert.equal(
    parseGymSuggestion({ gymName: "=HYPERLINK(\"http://evil\",\"x\")", area: "Jaipur", consent: true }).ok,
    false
  );
  assert.equal(
    parseGymSuggestion({ gymName: "Gold Gym", area: "Jaipur", contact: "javascript:alert(1)", consent: true }).ok,
    false
  );
});

test("formats plain inbox notification text", () => {
  const msg = suggestionInboxMessage({
    gymName: "Gold Gym",
    area: "Jaipur",
    name: "",
    contact: "",
  });
  assert.match(msg, /Gym name: Gold Gym/);
  assert.match(msg, /City \/ area: Jaipur/);
  assert.match(msg, /Suggested by: —/);
  assert.match(msg, /Phone \/ Instagram: —/);
});
