import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Inter remains the root font even if the generated next/font class differs between HTML and CSS", () => {
  assert.match(read("app/globals.css"), /:root\s*\{[^}]*--font-sans:\s*"Inter",\s*"Inter Fallback";/);
  assert.match(read("app/layout.tsx"), /import \{ Inter \} from "next\/font\/google"/);
  assert.match(read("app/layout.tsx"), /variable: "--font-sans"/);
  assert.match(read("app/layout.tsx"), /weight: \["400", "500", "600", "700"\]/);
  assert.match(read("app/layout.tsx"), /<body className="font-sans antialiased">/);
  assert.match(read("tailwind.config.ts"), /sans: \["var\(--font-sans\)"/);
});
