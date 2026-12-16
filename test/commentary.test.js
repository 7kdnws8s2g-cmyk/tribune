// Le commentaire ESPN (textes Opta) est transformé en actions pour la vue Match 2D.
import test from "node:test";
import assert from "node:assert/strict";
import { parseCommentary } from "../public/match2d.js";

const names = { homeId: "160", awayId: "819", home: ["Paris Saint-Germain", "PSG", "Paris"], away: ["Flamengo"] };
const list = [
  { sequence: 1, time: { displayValue: "12'" }, text: "Attempt saved. Ousmane Dembélé (Paris Saint-Germain) left footed shot from outside the box is saved in the centre of the goal." },
  { sequence: 2, time: { displayValue: "14'" }, text: "Corner,  Flamengo. Conceded by Marquinhos." },
  { sequence: 3, time: { displayValue: "20'" }, text: "Foul by Gerson (Flamengo)." },
  { sequence: 4, time: { displayValue: "20'" }, text: "Vitinha (Paris Saint-Germain) wins a free kick in the defensive half." },
  { sequence: 5, time: { displayValue: "33'" }, text: "Offside, Paris Saint-Germain. Achraf Hakimi tries a through ball, but Désiré Doué is caught offside." },
  { sequence: 6, time: { displayValue: "40'" }, text: "Pedro (Flamengo) is shown the yellow card for a bad foul." },
  { sequence: 7, time: { displayValue: "41'" }, text: "Attempt missed. Pedro (Flamengo) header from the centre of the box misses to the right." },
  { sequence: 8, time: { displayValue: "45'" }, text: "First Half ends, Paris Saint-Germain 0, Flamengo 0." },
];
test("actions du commentaire", () => {
  const a = parseCommentary(list, names);
  const k = a.map(x => `${x.kind}:${x.side}:${x.player}`);
  assert.deepEqual(k.slice(0, 7), [
    "shot:home:Ousmane Dembélé", "corner:away:", "foul:away:Gerson", "freekick:home:Vitinha",
    "offside:home:Désiré Doué", "card:away:Pedro", "shot:away:Pedro"]);
  assert.equal(a[0].res, "saved"); assert.equal(a[0].loc, "far");
  assert.equal(a[6].head, true); assert.equal(a[6].res, "missed");
  assert.equal(a[7].kind, "whistle");
});
