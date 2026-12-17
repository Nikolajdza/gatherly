import { Module } from "@nestjs/common";
import { VisionBoardsController } from "./vision-boards.controller";
import { VisionBoardsService } from "./vision-boards.service";

@Module({
  controllers: [VisionBoardsController],
  providers: [VisionBoardsService],
  exports: [VisionBoardsService],
})
export class VisionBoardsModule {}
