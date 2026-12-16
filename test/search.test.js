// La recherche du serveur trouve un joueur malgré les fautes, à partir des effectifs.
import test from "node:test";
import assert from "node:assert/strict";
import { build, search, status } from "../server/searchindex.js";

const standings = { children: [{ standings: { entries: [{ team: { id: "160", displayName: "Paris Saint-Germain", logos: [{ href: "psg.png" }] } }] } }] };
const roster = { athletes: [
  { id: "1271", displayName: "Achraf Hakimi", position: { displayName: "Defender" }, headshot: { href: "h.png" } },
  { id: "231388", displayName: "Ousmane Dembélé", position: { displayName: "Forward" } },
  { id: "9", displayName: "Désiré Doué", position: { displayName: "Midfielder" } }] };
const getJSON = async p => { if (p.includes("/standings")) { if (!p.includes("fra.1")) throw new Error("absent"); return standings; } return roster; };

test("index puis recherche tolérante", { timeout: 20000 }, async () => {
  await build(getJSON);
  assert.equal(status().players, 3);
  const r = search("hakimy");
  assert.equal(r.results[0].contents[0].displayName, "Achraf Hakimi");
  assert.equal(r.results[0].contents[0].uid, "s:600~a:1271");
  assert.equal(search("dembele").results[0].contents[0].displayName, "Ousmane Dembélé");
  assert.equal(search("paris saint germain").results[1].contents[0].displayName, "Paris Saint-Germain");
});
