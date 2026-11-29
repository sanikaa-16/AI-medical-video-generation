import { AppError } from "./errors";

/** A non-2xx answer from an external API: the request was answered with a status. */
export class ProviderHttpError extends AppError {
  constructor(
    readonly httpStatus: number,
    readonly code: string,
    message: string,
  ) {
    super(message, 502);
    this.name = "ProviderHttpError";
  }
}
