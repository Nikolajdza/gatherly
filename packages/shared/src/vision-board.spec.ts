import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { visionImageConfirmSchema, visionUploadSignSchema, VISION_IMAGE_MAX_BYTES } from "./schemas";
import { defaultVisionCategories, getTemplate, parseTemplateConfig, resolveTheme } from "./templates";

describe("vision board templates", () => {
  it("registers desire map and custom board as vision boards", () => {
    assert.equal(getTemplate("desire-map")?.type, "vision_board");
    assert.equal(getTemplate("vision-custom")?.type, "vision_board");
    assert.deepEqual(parseTemplateConfig("desire-map", {}), { version: 1, columns: 3 });
    assert.equal(resolveTheme("desire-map").font, "serif");
  });

  it("seeds nine localized desire map categories, centre is 'me'", () => {
    const en = defaultVisionCategories("desire-map", "en");
    assert.equal(en.length, 9);
    assert.equal(en[0]?.title, "Wealth");
    assert.equal(en[4]?.title, "Me & Beauty");
    const sr = defaultVisionCategories("desire-map", "sr-Latn");
    assert.equal(sr[0]?.title, "Bogatstvo");
    assert.equal(defaultVisionCategories("desire-map", "xx")[0]?.title, "Wealth");
  });

  it("returns copies so seeds cannot be mutated and custom boards start empty", () => {
    const first = defaultVisionCategories("desire-map", "en");
    first[0]!.title = "Changed";
    assert.equal(defaultVisionCategories("desire-map", "en")[0]?.title, "Wealth");
    assert.deepEqual(defaultVisionCategories("vision-custom", "en"), []);
  });

  it("validates image uploads", () => {
    const categoryId = "6f1c6c1e-2b0b-4c8e-9a43-8b8c3c4f9d10";
    assert.equal(visionUploadSignSchema.safeParse({ categoryId, fileName: "a.jpg", mimeType: "image/jpeg", sizeBytes: 1000 }).success, true);
    assert.equal(visionUploadSignSchema.safeParse({ categoryId, fileName: "a.svg", mimeType: "image/svg+xml", sizeBytes: 1000 }).success, false);
    assert.equal(visionUploadSignSchema.safeParse({ categoryId, fileName: "a.jpg", mimeType: "image/jpeg", sizeBytes: VISION_IMAGE_MAX_BYTES + 1 }).success, false);
    const confirmed = visionImageConfirmSchema.parse({ path: "x/y/z.jpg", mimeType: "image/png", sizeBytes: 10 });
    assert.equal(confirmed.caption, "");
  });
});
