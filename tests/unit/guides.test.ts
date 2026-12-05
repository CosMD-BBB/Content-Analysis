import { expect, test } from "vitest";
import { CATALOG } from "@/src/channels/catalog";
import { GUIDES } from "@/src/channels/guides";
import { APPS } from "@/src/connect/apps";
import { PROVIDERS } from "@/src/connect/providers";
import { PLATFORMS } from "@/src/db/constants";

test("every platform has a complete guide", () => {
  for (const p of PLATFORMS) {
    const g = GUIDES[p];
    expect(g, p).toBeDefined();
    expect(g.steps, p).toHaveLength(5);
    expect(g.troubleshooting.length, p).toBeGreaterThanOrEqual(2);
    expect(g.settingsUrl.startsWith("https://"), p).toBe(true);
    if (g.availability === "ready") expect(g.prepare.length, p).toBeGreaterThanOrEqual(2);
  }
});

test("lemon8 is manual only and matches the catalog", () => {
  expect(GUIDES.lemon8.availability).toBe("manual_only");
  expect(CATALOG.lemon8.post).toBe("no");
  expect(PROVIDERS.lemon8).toBeUndefined();
});

test("every platform with an API has a connector, and every connector's app has a setup guide", () => {
  for (const p of PLATFORMS) {
    if (p === "lemon8") continue;
    const pr = PROVIDERS[p];
    expect(pr, p).toBeDefined();
    if (pr!.app) {
      const app = APPS.find((a) => a.key === pr!.app);
      expect(app, p).toBeDefined();
      expect(app!.platforms, p).toContain(p);
      expect(app!.steps.length, p).toBeGreaterThanOrEqual(4);
      for (const k of pr!.needs) expect(app!.fields.map((f) => f.name), p).toContain(k);
      if (pr!.kind === "oauth") expect(app!.oauth, p).toBe(true);
    }
  }
});
