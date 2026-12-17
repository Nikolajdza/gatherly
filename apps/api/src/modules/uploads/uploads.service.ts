import { randomBytes } from "node:crypto";
import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../../database/prisma.service";
import { PermissionsService } from "../permissions/permissions.service";
import { StorageService } from "../storage/storage.service";

const buckets = {
  avatar: "avatars",
  cover: "covers",
  gallery: "galleries",
  attachment: "attachments",
} as const;

@Injectable()
export class UploadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly storage: StorageService,
  ) {}

  async sign(
    userId: string,
    input: {
      kind: keyof typeof buckets;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      experienceId?: string | null;
    },
  ) {
    if (input.kind !== "avatar") {
      if (!input.experienceId) {
        throw new BadRequestException({ code: "EXPERIENCE_REQUIRED", message: "Choose an experience for this upload." });
      }
      await this.permissions.requireRole(input.experienceId, userId, ["owner", "editor"]);
    }

    const bucket = buckets[input.kind];
    const path = `${userId}/${randomBytes(8).toString("hex")}-${safeFileName(input.fileName)}`;
    const signed = await this.storage.signUpload(bucket, path);

    await this.prisma.attachment.create({
      data: {
        ownerId: userId,
        experienceId: input.experienceId ?? null,
        bucket,
        path,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        kind: input.kind,
      },
    });

    const isPublic = bucket !== "attachments";
    return {
      bucket,
      path,
      token: signed.token,
      signedUrl: signed.signedUrl,
      publicUrl: isPublic ? this.storage.publicUrl(bucket, path) : null,
    };
  }
}

export function safeFileName(fileName: string) {
  return fileName.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-|-$/g, "").slice(-80) || "image";
}
