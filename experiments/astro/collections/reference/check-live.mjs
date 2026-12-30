import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import { dev } from "astro";

const server = await dev({ server: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
try {
  const url = `http://127.0.0.1:${server.address.port}/live.json`;
  const readings = JSON.parse(await readFile("fixtures/readings.json", "utf8"));
  for (const { input, expected } of readings) {
    if (input === null) await rm("fixtures/current.json", { force: true });
    else await writeFile("fixtures/current.json", JSON.stringify(input));
    const response = await fetch(url, { redirect: "error" });
    assert.equal(response.status, expected ? 200 : 503);
    assert.deepEqual(await response.json(), expected ? { level: expected } : { error: "unavailable" });
  }
} finally {
  await server.stop();
}
