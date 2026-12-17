import { randomBytes } from "node:crypto";
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  VISION_CATEGORIES_PER_BOARD,
  VISION_IMAGE_MAX_BYTES,
  VISION_IMAGES_PER_CATEGORY,
  visionImageMimeTypes,
  type VisionBoardView,
  type VisionCategoryInput as CategoryInput,
  type VisionCategoryPatch as CategoryPatch,
  type VisionImageConfirmInput as ConfirmInput,
  type VisionUploadSignInput as SignInput,
  type VisionUploadTicket,
} from "@gatherly/shared";
import { isUniqueViolation } from "../../common/http";
import { PrismaService } from "../../database/prisma.service";
import { canReadExperience } from "../experiences/experience.presenter";
import { PermissionsService } from "../permissions/permissions.service";
import { StorageService } from "../storage/storage.service";

export const VISION_BUCKET = "vision-boards";
const READ_URL_TTL_SECONDS = 6 * 60 * 60;
const extensions: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
@Injectable()
export class VisionBoardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly storage: StorageService,
  ) {}

  async view(experienceId: string): Promise<VisionBoardView> {
    const categories = await this.prisma.visionBoardCategory.findMany({
      where: { experienceId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      include: { images: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
    });
    const paths = categories.flatMap((category) => category.images.map((image) => image.storagePath));
    const urls = await this.storage.signedReadUrls(VISION_BUCKET, paths, READ_URL_TTL_SECONDS);
    return {
      categories: categories.map((category) => ({
        id: category.id,
        title: category.title,
        description: category.description,
        position: category.position,
        images: category.images.map((image) => ({
          id: image.id,
          categoryId: image.categoryId,
          caption: image.caption,
          position: image.position,
          version: image.storagePath.slice(image.storagePath.lastIndexOf("/") + 1),
          url: urls.get(image.storagePath) ?? null,
          mimeType: image.mimeType,
          sizeBytes: image.sizeBytes,
          width: image.width,
          height: image.height,
          createdAt: image.createdAt.toISOString(),
        })),
      })),
    };
  }

  async get(experienceId: string, userId: string) {
    const experience = await this.findBoard(experienceId);
    const member = await this.permissions.getMembership(experienceId, userId);
    if (!canReadExperience(experience, member?.role ?? null)) {
      throw new NotFoundException({ code: "NOT_FOUND", message: "Experience not found." });
    }
    return this.view(experienceId);
  }

  async createCategory(experienceId: string, userId: string, input: CategoryInput) {
    await this.requireEditor(experienceId, userId);
    const aggregate = await this.prisma.visionBoardCategory.aggregate({
      where: { experienceId },
      _count: { _all: true },
      _max: { position: true },
    });
    if (aggregate._count._all >= VISION_CATEGORIES_PER_BOARD) {
      throw new BadRequestException({ code: "TOO_MANY_CATEGORIES", message: `A board can have up to ${VISION_CATEGORIES_PER_BOARD} categories.` });
    }
    await this.prisma.visionBoardCategory.create({
      data: {
        experienceId,
        title: input.title,
        description: input.description,
        position: (aggregate._max.position ?? -1) + 1,
      },
    });
    return this.view(experienceId);
  }

  async updateCategory(experienceId: string, categoryId: string, userId: string, input: CategoryPatch) {
    await this.requireEditor(experienceId, userId);
    await this.requireCategory(experienceId, categoryId);
    await this.prisma.visionBoardCategory.update({
      where: { id: categoryId },
      data: { title: input.title, description: input.description },
    });
    return this.view(experienceId);
  }

  async removeCategory(experienceId: string, categoryId: string, userId: string) {
    await this.requireEditor(experienceId, userId);
    await this.requireCategory(experienceId, categoryId);
    const images = await this.prisma.visionBoardImage.findMany({ where: { categoryId }, select: { storagePath: true } });
    await this.prisma.visionBoardCategory.delete({ where: { id: categoryId } });
    await this.storage.remove(VISION_BUCKET, images.map((image) => image.storagePath));
    return this.view(experienceId);
  }

  async reorderCategories(experienceId: string, userId: string, orderedIds: string[]) {
    await this.requireEditor(experienceId, userId);
    const existing = await this.prisma.visionBoardCategory.findMany({ where: { experienceId }, select: { id: true } });
    assertSameSet(existing.map((row) => row.id), orderedIds);
    await this.prisma.$transaction(
      orderedIds.map((id, position) => this.prisma.visionBoardCategory.update({ where: { id }, data: { position } })),
    );
    return this.view(experienceId);
  }

  async signUpload(experienceId: string, userId: string, input: SignInput): Promise<VisionUploadTicket> {
    await this.requireEditor(experienceId, userId);
    await this.requireCategory(experienceId, input.categoryId);
    await this.storage.ensurePrivateBucket(VISION_BUCKET, {
      fileSizeLimit: VISION_IMAGE_MAX_BYTES,
      allowedMimeTypes: visionImageMimeTypes,
    });

    const path = visionImagePath(experienceId, input.categoryId, userId, input.mimeType);
    const signed = await this.storage.signUpload(VISION_BUCKET, path);
    await this.prisma.attachment.create({
      data: {
        ownerId: userId,
        experienceId,
        bucket: VISION_BUCKET,
        path,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        kind: "vision",
      },
    });
    return {
      bucket: VISION_BUCKET,
      path,
      token: signed.token,
      signedUrl: signed.signedUrl,
      publicUrl: null,
      categoryId: input.categoryId,
    };
  }

  async confirmImage(experienceId: string, categoryId: string, userId: string, input: ConfirmInput) {
    await this.requireEditor(experienceId, userId);
    await this.requireCategory(experienceId, categoryId);
    if (!isIssuedPath(input.path, experienceId, categoryId, userId)) {
      throw new BadRequestException({ code: "INVALID_UPLOAD", message: "This upload does not belong to the category." });
    }
    const ticket = await this.prisma.attachment.findFirst({
      where: { path: input.path, bucket: VISION_BUCKET, ownerId: userId, experienceId },
      select: { id: true },
    });
    if (!ticket) {
      throw new BadRequestException({ code: "INVALID_UPLOAD", message: "Upload ticket not found." });
    }

    const already = await this.prisma.visionBoardImage.findUnique({ where: { storagePath: input.path }, select: { id: true } });
    if (already) return this.view(experienceId);

    const data = {
      bucket: VISION_BUCKET,
      storagePath: input.path,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      width: input.width ?? null,
      height: input.height ?? null,
      uploadedById: userId,
    };

    try {
      if (input.replaceImageId) {
        const previous = await this.prisma.visionBoardImage.findFirst({
          where: { id: input.replaceImageId, categoryId, experienceId },
          select: { id: true, storagePath: true },
        });
        if (!previous) throw new NotFoundException({ code: "NOT_FOUND", message: "Image not found." });
        const oldPath = previous.storagePath;
        await this.prisma.visionBoardImage.update({ where: { id: previous.id }, data });
        await this.storage.remove(VISION_BUCKET, [oldPath]);
      } else {
        const aggregate = await this.prisma.visionBoardImage.aggregate({
          where: { categoryId },
          _count: { _all: true },
          _max: { position: true },
        });
        if (aggregate._count._all >= VISION_IMAGES_PER_CATEGORY) {
          await this.storage.remove(VISION_BUCKET, [input.path]);
          throw new BadRequestException({ code: "TOO_MANY_IMAGES", message: `A category can hold up to ${VISION_IMAGES_PER_CATEGORY} images.` });
        }
        await this.prisma.visionBoardImage.create({
          data: { ...data, categoryId, experienceId, caption: input.caption, position: (aggregate._max.position ?? -1) + 1 },
        });
      }
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
    return this.view(experienceId);
  }

  async updateImage(experienceId: string, imageId: string, userId: string, caption: string) {
    await this.requireEditor(experienceId, userId);
    await this.requireImage(experienceId, imageId);
    await this.prisma.visionBoardImage.update({ where: { id: imageId }, data: { caption } });
    return this.view(experienceId);
  }

  async removeImage(experienceId: string, imageId: string, userId: string) {
    await this.requireEditor(experienceId, userId);
    const image = await this.requireImage(experienceId, imageId);
    await this.prisma.visionBoardImage.delete({ where: { id: imageId } });
    await this.storage.remove(VISION_BUCKET, [image.storagePath]);
    return this.view(experienceId);
  }

  async reorderImages(experienceId: string, categoryId: string, userId: string, orderedIds: string[]) {
    await this.requireEditor(experienceId, userId);
    await this.requireCategory(experienceId, categoryId);
    const existing = await this.prisma.visionBoardImage.findMany({ where: { categoryId }, select: { id: true } });
    assertSameSet(existing.map((row) => row.id), orderedIds);
    await this.prisma.$transaction(
      orderedIds.map((id, position) => this.prisma.visionBoardImage.update({ where: { id }, data: { position } })),
    );
    return this.view(experienceId);
  }

  /** Paths to purge from storage after the experience row (and its cascade) is deleted. */
  async storagePathsFor(experienceId: string) {
    const images = await this.prisma.visionBoardImage.findMany({ where: { experienceId }, select: { storagePath: true } });
    return images.map((image) => image.storagePath);
  }

  async purgeFiles(paths: string[]) {
    await this.storage.remove(VISION_BUCKET, paths);
  }

  private async findBoard(experienceId: string) {
    const experience = await this.prisma.experience.findUnique({
      where: { id: experienceId },
      select: { id: true, type: true, status: true, visibility: true },
    });
    if (!experience) throw new NotFoundException({ code: "NOT_FOUND", message: "Experience not found." });
    if (experience.type !== "vision_board") {
      throw new BadRequestException({ code: "WRONG_TYPE", message: "This experience is not a vision board." });
    }
    return experience;
  }

  private async requireEditor(experienceId: string, userId: string) {
    await this.permissions.requireRole(experienceId, userId, ["owner", "editor"]);
    return this.findBoard(experienceId);
  }

  private async requireCategory(experienceId: string, categoryId: string) {
    const category = await this.prisma.visionBoardCategory.findFirst({ where: { id: categoryId, experienceId }, select: { id: true } });
    if (!category) throw new NotFoundException({ code: "NOT_FOUND", message: "Category not found." });
    return category;
  }

  private async requireImage(experienceId: string, imageId: string) {
    const image = await this.prisma.visionBoardImage.findFirst({
      where: { id: imageId, experienceId },
      select: { id: true, storagePath: true },
    });
    if (!image) throw new NotFoundException({ code: "NOT_FOUND", message: "Image not found." });
    return image;
  }
}

export function visionImagePath(experienceId: string, categoryId: string, userId: string, mimeType: string) {
  return `${experienceId}/${categoryId}/${userId}-${randomBytes(10).toString("hex")}.${extensions[mimeType] ?? "img"}`;
}

/** Only paths minted by `visionImagePath` for this board, category and uploader are accepted. */
export function isIssuedPath(path: string, experienceId: string, categoryId: string, userId: string) {
  const prefix = `${experienceId}/${categoryId}/${userId}-`;
  if (!path.startsWith(prefix)) return false;
  return /^[a-f0-9]{20}\.(jpg|png|webp|gif)$/.test(path.slice(prefix.length));
}

function assertSameSet(existing: string[], ordered: string[]) {
  const unique = new Set(ordered);
  if (unique.size !== ordered.length || unique.size !== existing.length || existing.some((id) => !unique.has(id))) {
    throw new ConflictException({ code: "STALE_ORDER", message: "The board changed. Refresh and try again." });
  }
}
