import { status } from "elysia";
import { ERROR_STATUS, type FeatureError } from "./constants";

export const httpError = (error: FeatureError): never => {
  throw status(ERROR_STATUS[error], { error });
};

export const mapDatabaseError = (error: unknown): never => {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error.code === "23505" || error.code === "23503")
  ) {
    httpError("CONFLICT");
  }
  throw error;
};
