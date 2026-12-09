import { AuthThrottle } from 'src/security/throttling';
import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  HttpCode,
  HttpStatus,
  ParseIntPipe,
  DefaultValuePipe,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserType } from 'generated/prisma';
import { RequireUserTypes } from 'src/auth/decorators/roles.decorator';
import { NotBlockedGuard } from 'src/auth/guards/not-blocked.guard';
import { HopitalRequester } from './hopital-access';

// Un admin gère tous les hôpitaux ; un hôpital, seulement le sien (contrôle dans le service)
const HOPITAL_MANAGERS = [UserType.ADMIN, UserType.SUPERADMIN, UserType.HOPITAL];
type AuthRequest = { user: HopitalRequester };
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { HopitalService } from './hopital.service';
import { CreateHopitalDto } from './dto/create-hopital.dto';
import { UpdateHopitalDto } from './dto/update-hopital.dto';
import { HopitalQueryDto } from './dto/hopital-query.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

import { AddMedecinsDto, RemoveMedecinsDto } from './dto/add-medecin.dto';
import { 
      ApiCreateHopital,
  ApiGetAllHopitaux,
  ApiGetHopitalById,
  ApiUpdateHopital,
  ApiAddMedecinsToHopital,
  ApiRemoveMedecinsFromHopital,
  ApiGetHopitalMedecins,
  ApiGetHopitalReservations,
  ApiGetHopitalStats,


 } from './decorators/api-hopital.decorator';

@ApiTags('Hôpitaux')
@Controller('api/v1/hopital')
export class HopitalController {
  constructor(private readonly hopitalService: HopitalService) {}

  @AuthThrottle()
  @Post()
  @ApiCreateHopital()
  async create(@Body() createDto: CreateHopitalDto) {
    return this.hopitalService.create(createDto);
  }

  @Get()
  @ApiBearerAuth('JWT-auth')
  @UseGuards(JwtAuthGuard)
  @ApiGetAllHopitaux()
 async findAll(
  @Query() query: HopitalQueryDto,
  @Query('medecinId') medecinId?: string
) {
  if (medecinId) {
    return this.hopitalService.findAllWithDoctorFilter(query, parseInt(medecinId));
  }
  return this.hopitalService.findAll(query);
}

  @Get(':id')
  @ApiBearerAuth('JWT-auth')
  @UseGuards(JwtAuthGuard)
  @ApiGetHopitalById()
  async findOne(@Param('id', ParseIntPipe) id: number) {
    return this.hopitalService.findOne(id);
  }

  @Patch(':id')
  @ApiUpdateHopital()
  // Sous la doc : le 403 détaillé de la doc n'est pas écrasé
  @RequireUserTypes(...HOPITAL_MANAGERS)
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() updateDto: UpdateHopitalDto,
    @Req() req: AuthRequest,
  ) {
    return this.hopitalService.update(id, updateDto, req.user);
  }

  @Post(':id/medecins')
  @ApiAddMedecinsToHopital()
  // Sous la doc : le 403 détaillé de la doc n'est pas écrasé
  @RequireUserTypes(...HOPITAL_MANAGERS)
  async addMedecins(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AddMedecinsDto,
    @Req() req: AuthRequest,
  ) {
    return this.hopitalService.addMedecins(id, dto, req.user);
  }

  @Delete(':id/medecins')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  // Pas de contrôle de rôle : un médecin peut se retirer lui-même (appli médecin)
  @UseGuards(JwtAuthGuard, NotBlockedGuard)
  @ApiRemoveMedecinsFromHopital()
  async removeMedecins(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RemoveMedecinsDto,
    @Req() req: AuthRequest,
  ) {
    return this.hopitalService.removeMedecins(id, dto, req.user);
  }

 @Get(':id/medecins')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard)
@ApiGetHopitalMedecins()
async getMedecins(
  @Param('id', ParseIntPipe) id: number,
  @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
  @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
  @Query('search') search?: string,  // Ajout du paramètre search
) {
  return this.hopitalService.getMedecins(id, page, limit, search);
}

  @Get(':id/reservations')
  @ApiGetHopitalReservations()
  // Sous la doc : le 403 détaillé de la doc n'est pas écrasé
  @RequireUserTypes(...HOPITAL_MANAGERS)
  async getReservations(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: any,
    @Req() req: AuthRequest,
  ) {
    return this.hopitalService.getReservations(id, query, req.user);
  }

  @Get(':id/stats')
  @ApiGetHopitalStats()
  // Sous la doc : le 403 détaillé de la doc n'est pas écrasé
  @RequireUserTypes(...HOPITAL_MANAGERS)
  async getStats(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthRequest,
  ) {
    return this.hopitalService.getStats(id, req.user);
  }
}