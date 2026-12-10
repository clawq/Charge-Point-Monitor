import path from "path";
import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import router from "./routes/index.js";

const IS_PROD = process.env.NODE_ENV === "production";

const app: Express = express();

// Trust the first proxy hop (Replit's load balancer) so that
// X-Forwarded-For is read correctly by rate-limiting and req.hostname.
app.set("trust proxy", 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc:  ["'self'"],
        scriptSrc:   ["'self'", "'unsafe-inline'"],
        styleSrc:    ["'self'", "'unsafe-inline'"],
        imgSrc:      ["'self'", "data:", "blob:"],
        connectSrc:  ["'self'", "wss:", "ws:"],
        fontSrc:     ["'self'"],
        objectSrc:   ["'none'"],
        frameAncestors: ["'self'"],
      },
    },
    crossOriginEmbedderPolicy: false,
  }),
);

// Build the allowed-origins set for production.
// CORS_ORIGIN overrides; REPLIT_DOMAINS covers the deployment domain automatically.
const productionAllowedOrigins = new Set<string>();
if (process.env.CORS_ORIGIN) productionAllowedOrigins.add(process.env.CORS_ORIGIN);
if (process.env.REPLIT_DOMAINS) {
  process.env.REPLIT_DOMAINS.split(",").forEach(d => {
    const domain = d.trim();
    if (domain) productionAllowedOrigins.add(`https://${domain}`);
  });
}
console.log(`[cors] IS_PROD=${IS_PROD} REPLIT_DOMAINS=${process.env.REPLIT_DOMAINS ?? "(not set)"} staticOrigins=[${[...productionAllowedOrigins].join(", ")}]`);

// Dynamic CORS: always allow requests whose Origin matches the server's own Host header
// (i.e. same-domain requests from the Replit-hosted frontend), plus any statically
// configured origins from REPLIT_DOMAINS / CORS_ORIGIN.
app.use((req, res, next) => {
  const sameHostOrigins = new Set(productionAllowedOrigins);
  // req.hostname honours X-Forwarded-Host (trust proxy is set above) so it
  // gives us the external domain the browser actually navigated to, not the
  // internal Docker/proxy hostname.  Build an https:// origin from it and
  // allow it — same-host requests from the Replit-hosted frontend always pass.
  if (req.hostname) {
    const scheme = (req.secure || req.headers["x-forwarded-proto"] === "https") ? "https" : "http";
    sameHostOrigins.add(`${scheme}://${req.hostname}`);
  }

  cors({
    origin: (origin, cb) => {
      if (!origin || sameHostOrigins.has(origin)) return cb(null, true);
      if (!IS_PROD || productionAllowedOrigins.size === 0) return cb(null, true);
      console.warn(`[cors] blocked origin="${origin}" allowed=[${[...sameHostOrigins].join(", ")}]`);
      return cb(new Error("CORS not allowed"));
    },
    credentials: true,
  })(req, res, next);
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many login attempts, please try again later" },
});

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please try again later" },
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

app.use("/api/auth/login", authLimiter);
app.use("/api", apiLimiter, router);

if (process.env.NODE_ENV === "production") {
  // Resolved from the workspace root (where the server process is started)
  const dashboardDist = path.resolve(process.cwd(), "artifacts/ev-dashboard/dist/public");
  app.use(express.static(dashboardDist));
  app.use((_req, res) => {
    res.sendFile(path.join(dashboardDist, "index.html"));
  });
}

export default app;
