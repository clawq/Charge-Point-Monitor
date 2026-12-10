import { Router } from "express";
import jwt from "jsonwebtoken";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

const IS_PROD = process.env.NODE_ENV === "production";

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: IS_PROD,
  sameSite: "lax" as const,
  maxAge: 7 * 24 * 60 * 60 * 1000,
};

router.post("/auth/login", (req, res) => {
  const AUTH_SECRET = process.env.AUTH_SECRET;
  const AUTH_PASSWORD = process.env.AUTH_PASSWORD;
  const { password } = req.body as { password?: string };

  if (!AUTH_PASSWORD) {
    res.status(503).json({ error: "Authentication not configured. Set AUTH_PASSWORD secret." });
    return;
  }

  if (!AUTH_SECRET) {
    res.status(503).json({ error: "Server misconfiguration: AUTH_SECRET not set." });
    return;
  }

  if (!password || password !== AUTH_PASSWORD) {
    res.status(401).json({ error: "Invalid password" });
    return;
  }

  const token = jwt.sign({ sub: "team" }, AUTH_SECRET, { expiresIn: "7d" });
  res.cookie("ev_session", token, COOKIE_OPTIONS);
  res.json({ ok: true });
});

router.post("/auth/logout", (_req, res) => {
  res.clearCookie("ev_session");
  res.json({ ok: true });
});

router.get("/auth/me", requireAuth, (_req, res) => {
  res.json({ authenticated: true });
});

export default router;
