import { Module } from "@nestjs/common";
import { VisionBoardsModule } from "../vision-boards/vision-boards.module";
import { ExperiencesController } from "./experiences.controller";
import { ExperiencesService } from "./experiences.service";

@Module({
  imports: [VisionBoardsModule],
  controllers: [ExperiencesController],
  providers: [ExperiencesService],
  exports: [ExperiencesService],
})
export class ExperiencesModule {}
