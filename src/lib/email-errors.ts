export class EmailRequestError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "EmailRequestError";
    this.status = status;
  }
}
