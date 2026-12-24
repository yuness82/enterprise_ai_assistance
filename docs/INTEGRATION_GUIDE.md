# Host Application Integration Guide (Angular + NestJS)

## 1. NestJS Backend Token Exchange (SSO Integrated Apps)

Install `@enterprise-ai/auth-sdk` in your existing NestJS application (e.g., `LOAN`, `HRM`, `PAYROLL`):

```typescript
import { Controller, Post, Req, UseGuards } from '@nestjs/common';
import { AiAuthClient } from '@enterprise-ai/auth-sdk';

@Controller('ai')
export class HostAiController {
  private readonly aiClient = new AiAuthClient({
    aiApiBaseUrl: process.env.AI_API_URL!,
    serviceApiKey: process.env.AI_INTERNAL_SERVICE_KEY!,
    applicationCode: 'LOAN',
  });

  @Post('assistant-token')
  async getAssistantToken(@Req() req: { headers: { authorization?: string } }) {
    const ssoToken = req.headers.authorization?.replace('Bearer ', '') ?? '';
    return this.aiClient.exchangeSsoToken(ssoToken);
  }
}
```

## 2. Angular Frontend Widget Integration

Include the Web Component script served by Nginx and place the tag in your root `app.component.html`:

```html
<script type="module" src="https://ai.internal.local/widget/assistant.js"></script>
<enterprise-ai-assistant
  application-code="LOAN"
  api-base="https://ai.internal.local/api/v1"
  [attr.current-route]="currentRoute"
></enterprise-ai-assistant>
```

Pass the exchanged Assistant JWT to the widget (for authenticated employees):

```typescript
window.dispatchEvent(
  new CustomEvent('enterprise-ai:token-updated', { detail: { token: assistantToken } })
);
```

Listen for safe navigation suggestions from the assistant:

```typescript
window.addEventListener('enterprise-ai:navigate', (event: Event) => {
  const { route } = (event as CustomEvent<{ route: string }>).detail;
  this.router.navigateByUrl(route);
});
```
