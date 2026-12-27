import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Keep CLI-managed credentials outside application and Vite dotenv paths.
  envFiles: ["server/postgres.local/neon-staging/cli-pull-local.env"],
  auth: false,
});
