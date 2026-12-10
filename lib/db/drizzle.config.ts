import { defineConfig } from "drizzle-kit";
import path from "path";

const rawUrl = process.env.AIVEN_DATABASE_URL || process.env.DATABASE_URL;

if (!rawUrl) {
  throw new Error("DATABASE_URL or AIVEN_DATABASE_URL must be set.");
}

const isAiven = rawUrl.includes("aivencloud.com");
const url = isAiven ? rawUrl.replace(/[?&]sslmode=[^&]+/, "") : rawUrl;

export default defineConfig({
  schema: path.join(__dirname, "./src/schema/index.ts"),
  dialect: "postgresql",
  dbCredentials: {
    url,
    ssl: isAiven ? { rejectUnauthorized: false } : undefined,
  },
});
