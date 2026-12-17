import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  reorderItemsSchema,
  visionCategoryInputSchema,
  visionCategoryPatchSchema,
  visionImageConfirmSchema,
  visionImagePatchSchema,
  visionUploadSignSchema,
} from "@gatherly/shared";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { parseBody } from "../../common/http";
import type { AuthUser } from "../../common/types/auth-user";
import { VisionBoardsService } from "./vision-boards.service";

const uuid = new ParseUUIDPipe();

@ApiTags("vision-boards")
@ApiBearerAuth()
@Controller("experiences/:experienceId/vision")
export class VisionBoardsController {
  constructor(private readonly vision: VisionBoardsService) {}

  @Get()
  get(@CurrentUser() user: AuthUser, @Param("experienceId", uuid) experienceId: string) {
    return this.vision.get(experienceId, user.id);
  }

  @Post("categories")
  createCategory(@CurrentUser() user: AuthUser, @Param("experienceId", uuid) experienceId: string, @Body() body: unknown) {
    return this.vision.createCategory(experienceId, user.id, parseBody(visionCategoryInputSchema, body));
  }

  @Post("categories/reorder")
  reorderCategories(@CurrentUser() user: AuthUser, @Param("experienceId", uuid) experienceId: string, @Body() body: unknown) {
    return this.vision.reorderCategories(experienceId, user.id, parseBody(reorderItemsSchema, body).orderedIds);
  }

  @Patch("categories/:categoryId")
  updateCategory(
    @CurrentUser() user: AuthUser,
    @Param("experienceId", uuid) experienceId: string,
    @Param("categoryId", uuid) categoryId: string,
    @Body() body: unknown,
  ) {
    return this.vision.updateCategory(experienceId, categoryId, user.id, parseBody(visionCategoryPatchSchema, body));
  }

  @Delete("categories/:categoryId")
  removeCategory(
    @CurrentUser() user: AuthUser,
    @Param("experienceId", uuid) experienceId: string,
    @Param("categoryId", uuid) categoryId: string,
  ) {
    return this.vision.removeCategory(experienceId, categoryId, user.id);
  }

  @Post("uploads")
  signUpload(@CurrentUser() user: AuthUser, @Param("experienceId", uuid) experienceId: string, @Body() body: unknown) {
    return this.vision.signUpload(experienceId, user.id, parseBody(visionUploadSignSchema, body));
  }

  @Post("categories/:categoryId/images")
  confirmImage(
    @CurrentUser() user: AuthUser,
    @Param("experienceId", uuid) experienceId: string,
    @Param("categoryId", uuid) categoryId: string,
    @Body() body: unknown,
  ) {
    return this.vision.confirmImage(experienceId, categoryId, user.id, parseBody(visionImageConfirmSchema, body));
  }

  @Post("categories/:categoryId/images/reorder")
  reorderImages(
    @CurrentUser() user: AuthUser,
    @Param("experienceId", uuid) experienceId: string,
    @Param("categoryId", uuid) categoryId: string,
    @Body() body: unknown,
  ) {
    return this.vision.reorderImages(experienceId, categoryId, user.id, parseBody(reorderItemsSchema, body).orderedIds);
  }

  @Patch("images/:imageId")
  updateImage(
    @CurrentUser() user: AuthUser,
    @Param("experienceId", uuid) experienceId: string,
    @Param("imageId", uuid) imageId: string,
    @Body() body: unknown,
  ) {
    return this.vision.updateImage(experienceId, imageId, user.id, parseBody(visionImagePatchSchema, body).caption);
  }

  @Delete("images/:imageId")
  removeImage(
    @CurrentUser() user: AuthUser,
    @Param("experienceId", uuid) experienceId: string,
    @Param("imageId", uuid) imageId: string,
  ) {
    return this.vision.removeImage(experienceId, imageId, user.id);
  }
}
