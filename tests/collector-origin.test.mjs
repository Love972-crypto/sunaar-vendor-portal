import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("server proxy targets only the secure Hostinger n8n origin", async () => {
  const source = await readFile(new URL("../app/api/vendor/_proxy.ts", import.meta.url), "utf8");

  assert.match(source, /const COLLECTOR_ORIGIN = "https:\/\/n8n-a1nf\.srv1541408\.hstgr\.cloud";/);
  assert.doesNotMatch(source, /lovepreet11912259\.app\.n8n\.cloud/);
  assert.doesNotMatch(source, /http:\/\//);
  assert.match(source, /redirect:\s*"error"/);
});
