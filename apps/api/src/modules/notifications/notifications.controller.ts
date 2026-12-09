import { Controller, Get, Param, Patch, Post, Query, Sse, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { AuthUserContext, CurrentUser } from '../../common/auth/auth.decorators';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(
    @CurrentUser() user: AuthUserContext,
    @Query('limit') limit = '50',
    @Query('offset') offset = '0',
  ) {
    return this.notifications.listForUser(user.userId, Math.min(Number(limit) || 50, 100), Number(offset) || 0);
  }

  @Sse('stream')
  stream(@CurrentUser() user: AuthUserContext): Observable<MessageEvent> {
    return this.notifications.subscribeUser(user.userId);
  }

  @Patch(':id/read')
  markRead(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    return this.notifications.markRead(user.userId, id);
  }

  @Post('read-all')
  markAllRead(@CurrentUser() user: AuthUserContext) {
    return this.notifications.markAllRead(user.userId);
  }
}
