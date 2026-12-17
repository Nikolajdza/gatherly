-- Vision Board / Desire Map
ALTER TYPE "experience_type" ADD VALUE IF NOT EXISTS 'vision_board';

CREATE TABLE IF NOT EXISTS "vision_board_categories" (
  "id" UUID NOT NULL,
  "experience_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "position" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "vision_board_categories_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "vision_board_images" (
  "id" UUID NOT NULL,
  "category_id" UUID NOT NULL,
  "experience_id" UUID NOT NULL,
  "uploaded_by_id" UUID NOT NULL,
  "bucket" TEXT NOT NULL,
  "storage_path" TEXT NOT NULL,
  "caption" TEXT NOT NULL DEFAULT '',
  "position" INTEGER NOT NULL DEFAULT 0,
  "mime_type" TEXT NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "width" INTEGER,
  "height" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "vision_board_images_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "vision_board_categories_experience_id_position_idx" ON "vision_board_categories"("experience_id", "position");
CREATE UNIQUE INDEX IF NOT EXISTS "vision_board_images_storage_path_key" ON "vision_board_images"("storage_path");
CREATE INDEX IF NOT EXISTS "vision_board_images_category_id_position_idx" ON "vision_board_images"("category_id", "position");
CREATE INDEX IF NOT EXISTS "vision_board_images_experience_id_idx" ON "vision_board_images"("experience_id");

ALTER TABLE "vision_board_categories"
  ADD CONSTRAINT "vision_board_categories_experience_id_fkey"
  FOREIGN KEY ("experience_id") REFERENCES "experiences"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "vision_board_images"
  ADD CONSTRAINT "vision_board_images_category_id_fkey"
  FOREIGN KEY ("category_id") REFERENCES "vision_board_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "vision_board_images"
  ADD CONSTRAINT "vision_board_images_experience_id_fkey"
  FOREIGN KEY ("experience_id") REFERENCES "experiences"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "vision_board_images"
  ADD CONSTRAINT "vision_board_images_uploaded_by_id_fkey"
  FOREIGN KEY ("uploaded_by_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same policy as the rest of the schema: only the NestJS API (table owner) touches these rows.
ALTER TABLE "vision_board_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vision_board_images" ENABLE ROW LEVEL SECURITY;
