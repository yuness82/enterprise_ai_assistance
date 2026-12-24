import { Body, Controller, Get, Headers, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { IdentityGuard } from './identity.guard';

@ApiTags('Authentication')
@Controller('api/v1/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('local/login')
  loginLocal(@Body() body: { username: string; password: string }) {
    return this.authService.loginLocal(body.username, body.password);
  }

  @Post('local/refresh')
  refresh(@Body() body: { refreshToken: string }) {
    return this.authService.refreshLocalToken(body.refreshToken);
  }

  @Post('local/logout')
  logout(@Headers('authorization') authHeader?: string) {
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
    return this.authService.logout(token);
  }

  @Post('sso/exchange')
  exchangeSso(@Body() body: { ssoToken: string; applicationCode: string }) {
    return this.authService.exchangeSsoToken(body.ssoToken, body.applicationCode);
  }

  @Post('public/session')
  createPublicSession(
    @Body() body: { applicationCode: string },
    @Headers('origin') origin?: string,
  ) {
    return this.authService.createAnonymousPublicSession(body.applicationCode, origin);
  }

  @ApiBearerAuth()
  @UseGuards(IdentityGuard)
  @Get('me')
  me(@Req() req: { principal: unknown }) {
    return req.principal;
  }
}
