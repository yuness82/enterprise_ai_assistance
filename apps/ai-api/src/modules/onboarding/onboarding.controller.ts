import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResolvedPrincipal } from '@enterprise-ai/shared-types';
import { IdentityGuard } from '../auth/identity.guard';

export interface OnboardingProgressRecord {
  userId: string;
  tourId: string;
  tourVersion: string;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED' | 'DISMISSED';
  currentStep: number;
  updatedAt: string;
}

@ApiTags('End-User Onboarding & Guided Tours')
@ApiBearerAuth()
@UseGuards(IdentityGuard)
@Controller('api/v1/onboarding')
export class OnboardingController {
  private progress = new Map<string, OnboardingProgressRecord>();

  @Get('state/:tourId')
  getState(@Param('tourId') tourId: string, @Req() req: { principal: ResolvedPrincipal }) {
    const key = `${req.principal.principalId}:${tourId}`;
    return (
      this.progress.get(key) ?? {
        userId: req.principal.principalId,
        tourId,
        tourVersion: '1.0.0',
        status: 'NOT_STARTED',
        currentStep: 0,
        updatedAt: new Date().toISOString(),
      }
    );
  }

  @Post('state/:tourId')
  saveState(
    @Param('tourId') tourId: string,
    @Body()
    body: {
      tourVersion?: string;
      status: OnboardingProgressRecord['status'];
      currentStep: number;
    },
    @Req() req: { principal: ResolvedPrincipal },
  ) {
    const key = `${req.principal.principalId}:${tourId}`;
    const record: OnboardingProgressRecord = {
      userId: req.principal.principalId,
      tourId,
      tourVersion: body.tourVersion ?? '1.0.0',
      status: body.status,
      currentStep: body.currentStep,
      updatedAt: new Date().toISOString(),
    };
    this.progress.set(key, record);
    return record;
  }

  @Get('tours/:tourId')
  getTourDefinition(@Param('tourId') tourId: string, @Req() req: { principal: ResolvedPrincipal }) {
    const isAdmin = req.principal.roles.includes('SUPER_ADMIN') || req.principal.roles.includes('ADMIN');
    if (tourId === 'admin-console' && isAdmin) {
      return {
        tourId,
        version: '1.0.0',
        steps: [
          { target: 'aside', title: 'منوی مدیریت متمرکز', body: 'از این بخش می‌توانید سازمان‌ها، کاربران، اسناد، منابع رم و پشتیبان‌گیری را مدیریت کنید.' },
          { target: '.topbar', title: 'نوار وضعیت آفلاین', body: 'وضعیت آفلاین بودن سیستم و دکمه بروزرسانی لحظه‌ای در اینجا قرار دارد.' },
          { target: 'main', title: 'فضای عملیات', body: 'تمام تنظیمات از طریق APIهای واقعی سرور بدون نیاز به ویرایش فایل کانفیگ ذخیره می‌شوند.' },
        ],
      };
    }
    return {
      tourId: 'widget-assistant',
      version: '1.0.0',
      steps: [
        { target: '.header', title: 'دستیار هوشمند سازمانی', body: 'در این پنجره می‌توانید سوالات خود را درباره فرآیندها، اسناد و منوهای سامانه بپرسید.' },
        { target: '.messages', title: 'پاسخ‌های مستند و مسیرها', body: 'پاسخ‌ها همراه با منبع معتبر و دکمه هدایت مستقیم به منوی مورد نظر نمایش داده می‌شوند.' },
        { target: 'form.footer', title: 'ارسال پرسش', body: 'سوال خود را به فارسی تایپ و ارسال کنید.' },
      ],
    };
  }
}
