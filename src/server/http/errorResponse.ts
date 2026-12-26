import type { Response } from "express";
import { isAppError } from "./appError";

export function handleRequestError(res: Response, error: unknown): void {
  if (isAppError(error)) {
    res.status(error.status).json({
      error: error.message,
      code: error.code
    });
    return;
  }

  if (hasType(error, "entity.parse.failed")) {
    res.status(400).json({
      error: "Request body must be valid JSON.",
      code: "validation_error"
    });
    return;
  }

  if (hasType(error, "entity.too.large")) {
    res.status(413).json({
      error: "That is too large to send.",
      code: "too_large"
    });
    return;
  }

  res.status(500).json({
    error: "Internal server error.",
    code: "internal_error"
  });
}

/** Errors from the body parsers carry a `type`. */
function hasType(error: unknown, type: string): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const record = error as Record<string, unknown>;
  return record.type === type;
}
