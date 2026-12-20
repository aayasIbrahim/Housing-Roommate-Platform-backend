import { NextFunction, Request, Response } from "express";
import z from "zod";
import { catchAsync } from "../utils/catchAsync";
import httpStatus from "http-status";
import { AppError } from "../utils/AppError";

type RequestPart = "body" | "query" | "params";

export const validateRequest = (
  zodSchema: z.ZodObject<z.ZodRawShape>,
  part: RequestPart = "body",
) => {
  return catchAsync((req: Request, res: Response, next: NextFunction) => {
    const result = zodSchema.safeParse(req[part] ?? {});

    if (!result.success) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        result.error.issues[0].message,
      );
    }

    // Express 5 exposes req.query as a read-only getter, so validated query
    // values are not written back. Controllers/services already coerce their
    // own query values. Body and params are safe to replace.
    if (part === "body") {
      req.body = result.data;
    } else if (part === "params") {
      req.params = result.data as Request["params"];
    }

    next();
  });
};
