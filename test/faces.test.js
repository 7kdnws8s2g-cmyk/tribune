// La photo d'un joueur est trouvée sur Wikipédia (page de footballeur au même nom), sinon sur TheSportsDB.
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { init, face } from "../server/faces.js";

test("photo via Wikipédia puis TheSportsDB", { timeout: 20000 }, async () => {
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (url.includes("en.wikipedia") && url.includes("Mbapp")) return new Response(JSON.stringify({ query: { pages: {
      1: { index: 2, title: "Ethan Mbappé", description: "French footballer", thumbnail: { source: "ethan.jpg" } },
      2: { index: 1, title: "Kylian Mbappé", description: "French footballer (born 1998)", thumbnail: { source: "kylian.jpg" } } } } }));
    if (url.includes("wikipedia")) return new Response(JSON.stringify({ query: { pages: {} } }));
    if (url.includes("thesportsdb")) return new Response(JSON.stringify({ player: [{ strPlayer: "Joao Neves", strSport: "Soccer", strCutout: "neves.png" }] }));
    return new Response("{}", { status: 404 });
  };
  init(fs.mkdtempSync(path.join(os.tmpdir(), "faces-")));
  assert.equal(await face("Kylian Mbappé"), "kylian.jpg");
  assert.equal(await face("João Neves"), "neves.png");
  const n = calls.length;
  assert.equal(await face("Kylian Mbappé"), "kylian.jpg"); // en cache
  assert.equal(calls.length, n);
});
