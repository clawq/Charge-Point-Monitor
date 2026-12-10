import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

const IS_PROD = process.env.NODE_ENV === "production";

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const AUTH_SECRET = process.env.AUTH_SECRET;

  if (!AUTH_SECRET) {
    if (IS_PROD) {
      res.status(500).json({ error: "Server misconfiguration: AUTH_SECRET not set" });
      return;
    }
    next();
    return;
  }

  const token = (req.cookies as Record<string, string | undefined>)?.ev_session;
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  try {
    jwt.verify(token, AUTH_SECRET);
    next();
  } catch {
    res.clearCookie("ev_session");
    res.status(401).json({ error: "Session expired" });
  }
}
