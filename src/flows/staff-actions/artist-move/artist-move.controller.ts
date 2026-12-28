import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { AppointmentMovedToArtistDto, MoveAppointmentToArtistDto, MoveProjectToArtistDto, ProjectMovedToArtistDto } from './artist-move.dto.js';
import { ArtistMoveService } from './artist-move.service.js';

const REFUSALS =
  '409 `artist_not_available` says why the artist is not free then (send `allowException` to move it anyway), `artist_unchanged` when it is already theirs, `staff_inactive` for a member who left. 403 for an artist moving what is not theirs.';

@ApiTags('appointments')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('appointments')
export class AppointmentArtistController {
  constructor(private readonly moves: ArtistMoveService) {}

  @Post(':id/artist')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Hand an appointment to another artist',
    description: `BC-131. Its Google event leaves the previous artist's calendar and the team is notified with both names. \`moveProject\` gives the artist the project too; \`notifyCustomer: false\` keeps it from the customer, who is otherwise told and asked whether it suits them; \`customerTold\` in the answer says whether it reached them. ${REFUSALS}`,
  })
  @ApiProblems(400, 403, 404, 409)
  @ZodResponse({ status: 200, type: AppointmentMovedToArtistDto })
  move(@Param('id') id: string, @Body() dto: MoveAppointmentToArtistDto, @CurrentUser() actor: AuthUser): Promise<AppointmentMovedToArtistDto> {
    return this.moves.moveAppointment(id, dto, actor);
  }
}

@ApiTags('projects')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('projects')
export class ProjectArtistController {
  constructor(private readonly moves: ArtistMoveService) {}

  @Post(':id/artist')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Hand a project to another artist, with its open appointments',
    description: `BC-131. The artist manages the project from now on and the bot books its next sessions with them. Unless \`moveAppointments\` is false, its pending and confirmed appointments that are still ahead go with it, all or none. ${REFUSALS}`,
  })
  @ApiProblems(400, 403, 404, 409)
  @ZodResponse({ status: 200, type: ProjectMovedToArtistDto })
  move(@Param('id') id: string, @Body() dto: MoveProjectToArtistDto, @CurrentUser() actor: AuthUser): Promise<ProjectMovedToArtistDto> {
    return this.moves.moveProject(id, dto, actor);
  }
}
