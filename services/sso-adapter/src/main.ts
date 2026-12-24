import { createSsoAdapterApp } from './app';

const port = Number(process.env.PORT ?? 3010);
const app = createSsoAdapterApp();
app.listen(port, () => {
  console.log(`sso-adapter listening on port ${port}`);
});
