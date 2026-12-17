import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from "@nestjs/common";
import { isIssuedPath, VisionBoardsService, visionImagePath } from "./vision-boards.service";

const EXP = "11111111-1111-4111-8111-111111111111";
const CAT = "22222222-2222-4222-8222-222222222222";
const OTHER_CAT = "33333333-3333-4333-8333-333333333333";
const USER = "44444444-4444-4444-8444-444444444444";

type Row = Record<string, unknown>;

function setup(options: { role?: "owner" | "editor" | "viewer" | null; type?: string; visibility?: string } = {}) {
  const role = options.role === undefined ? "owner" : options.role;
  const categories: Row[] = [{ id: CAT, experienceId: EXP, title: "Wealth", description: "", position: 0, createdAt: new Date() }];
  const images: Row[] = [];
  const attachments: Row[] = [];
  const removed: string[] = [];

  const prisma = {
    experience: {
      findUnique: async () => ({ id: EXP, type: options.type ?? "vision_board", status: "active", visibility: options.visibility ?? "private" }),
    },
    visionBoardCategory: {
      findFirst: async ({ where }: { where: Row }) => categories.find((row) => row.id === where.id && row.experienceId === where.experienceId) ?? null,
      findMany: async ({ where }: { where: Row }) =>
        categories
          .filter((row) => row.experienceId === where.experienceId)
          .map((row) => ({ ...row, images: images.filter((image) => image.categoryId === row.id) })),
      aggregate: async () => ({ _count: { _all: categories.length }, _max: { position: categories.length - 1 } }),
      create: async ({ data }: { data: Row }) => { categories.push({ id: `cat-${categories.length}`, createdAt: new Date(), ...data }); },
      update: async ({ where, data }: { where: Row; data: Row }) => Object.assign(categories.find((row) => row.id === where.id)!, data),
      delete: async ({ where }: { where: Row }) => { categories.splice(categories.findIndex((row) => row.id === where.id), 1); },
    },
    visionBoardImage: {
      findMany: async ({ where }: { where: Row }) =>
        images.filter((row) => (where.categoryId ? row.categoryId === where.categoryId : row.experienceId === where.experienceId)),
      findUnique: async ({ where }: { where: Row }) => images.find((row) => row.storagePath === where.storagePath) ?? null,
      findFirst: async ({ where }: { where: Row }) => images.find((row) => row.id === where.id && row.experienceId === where.experienceId) ?? null,
      aggregate: async ({ where }: { where: Row }) => {
        const inCategory = images.filter((row) => row.categoryId === where.categoryId);
        return { _count: { _all: inCategory.length }, _max: { position: inCategory.length ? inCategory.length - 1 : null } };
      },
      create: async ({ data }: { data: Row }) => { images.push({ id: `img-${images.length}`, createdAt: new Date(), ...data }); },
      update: async ({ where, data }: { where: Row; data: Row }) => Object.assign(images.find((row) => row.id === where.id)!, data),
      delete: async ({ where }: { where: Row }) => { images.splice(images.findIndex((row) => row.id === where.id), 1); },
    },
    attachment: {
      create: async ({ data }: { data: Row }) => { attachments.push(data); },
      findFirst: async ({ where }: { where: Row }) =>
        attachments.find((row) => row.path === where.path && row.ownerId === where.ownerId && row.experienceId === where.experienceId) ?? null,
    },
    $transaction: async (operations: Promise<unknown>[]) => Promise.all(operations),
  };

  const permissions = {
    getMembership: async () => (role ? { role } : null),
    requireRole: async (_experienceId: string, _userId: string, roles: string[]) => {
      if (!role) throw new NotFoundException();
      if (!roles.includes(role)) throw new ForbiddenException();
      return { role };
    },
  };

  const storage = {
    configured: true,
    ensurePrivateBucket: async () => undefined,
    signUpload: async (_bucket: string, path: string) => ({ path, token: "tok", signedUrl: `https://storage/${path}?token=tok` }),
    signedReadUrls: async (_bucket: string, paths: string[]) => new Map(paths.map((path) => [path, `https://read/${path}`])),
    remove: async (_bucket: string, paths: string[]) => { removed.push(...paths); },
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const service = new VisionBoardsService(prisma as any, permissions as any, storage as any);
  return { service, categories, images, attachments, removed };
}

async function upload(service: VisionBoardsService, categoryId = CAT) {
  const ticket = await service.signUpload(EXP, USER, { categoryId, fileName: "beach.jpg", mimeType: "image/jpeg", sizeBytes: 1200 });
  return service.confirmImage(EXP, categoryId, USER, { path: ticket.path, mimeType: "image/jpeg", sizeBytes: 1200, caption: "" });
}

describe("vision board storage paths", () => {
  it("only accepts paths minted for the same board, category and uploader", () => {
    const path = visionImagePath(EXP, CAT, USER, "image/webp");
    assert.equal(isIssuedPath(path, EXP, CAT, USER), true);
    assert.equal(isIssuedPath(path, EXP, OTHER_CAT, USER), false);
    assert.equal(isIssuedPath(path, EXP, CAT, "someone-else"), false);
    assert.equal(isIssuedPath(`${EXP}/${CAT}/${USER}-../../etc.jpg`, EXP, CAT, USER), false);
  });
});

describe("vision board service", () => {
  it("uploads, signs read URLs and ignores a duplicate confirm", async () => {
    const { service, images } = setup();
    const ticket = await service.signUpload(EXP, USER, { categoryId: CAT, fileName: "a.jpg", mimeType: "image/jpeg", sizeBytes: 10 });
    const confirm = { path: ticket.path, mimeType: "image/jpeg" as const, sizeBytes: 10, caption: "Sea" };
    const view = await service.confirmImage(EXP, CAT, USER, confirm);
    await service.confirmImage(EXP, CAT, USER, confirm);
    assert.equal(images.length, 1);
    assert.equal(view.categories[0]?.images[0]?.caption, "Sea");
    assert.match(view.categories[0]?.images[0]?.url ?? "", /^https:\/\/read\//);
  });

  it("rejects confirming a path without an upload ticket", async () => {
    const { service } = setup();
    const path = visionImagePath(EXP, CAT, USER, "image/png");
    await assert.rejects(service.confirmImage(EXP, CAT, USER, { path, mimeType: "image/png", sizeBytes: 5, caption: "" }), BadRequestException);
  });

  it("does not let viewers or strangers edit, and hides private boards from strangers", async () => {
    await assert.rejects(setup({ role: "viewer" }).service.createCategory(EXP, USER, { title: "X", description: "" }), ForbiddenException);
    await assert.rejects(setup({ role: null }).service.createCategory(EXP, USER, { title: "X", description: "" }), NotFoundException);
    await assert.rejects(setup({ role: null }).service.get(EXP, USER), NotFoundException);
    const visible = await setup({ role: null, visibility: "unlisted" }).service.get(EXP, USER);
    assert.equal(visible.categories.length, 1);
  });

  it("refuses to treat other experience types as boards", async () => {
    await assert.rejects(setup({ type: "task_list" }).service.createCategory(EXP, USER, { title: "X", description: "" }), BadRequestException);
  });

  it("returns 404 for a category of another board", async () => {
    const { service } = setup();
    await assert.rejects(service.updateCategory(EXP, OTHER_CAT, USER, { title: "Nope" }), NotFoundException);
  });

  it("removes stored files when an image or a category is deleted", async () => {
    const { service, images, removed } = setup();
    await upload(service);
    await upload(service);
    const first = images[0]!;
    await service.removeImage(EXP, first.id as string, USER);
    assert.deepEqual(removed, [first.storagePath]);
    const second = images[0]!;
    await service.removeCategory(EXP, CAT, USER);
    assert.equal(removed.includes(second.storagePath as string), true);
  });

  it("replaces an image in place and deletes the old file", async () => {
    const { service, images, removed } = setup();
    await upload(service);
    const original = { ...images[0]! };
    const ticket = await service.signUpload(EXP, USER, { categoryId: CAT, fileName: "b.png", mimeType: "image/png", sizeBytes: 20 });
    await service.confirmImage(EXP, CAT, USER, { path: ticket.path, mimeType: "image/png", sizeBytes: 20, caption: "", replaceImageId: original.id as string });
    assert.equal(images.length, 1);
    assert.equal(images[0]?.storagePath, ticket.path);
    assert.deepEqual(removed, [original.storagePath]);
  });

  it("rejects a stale reorder", async () => {
    const { service } = setup();
    await assert.rejects(service.reorderCategories(EXP, USER, [CAT, OTHER_CAT]), ConflictException);
    const view = await service.reorderCategories(EXP, USER, [CAT]);
    assert.equal(view.categories[0]?.id, CAT);
  });
});
