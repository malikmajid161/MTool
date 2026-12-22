/** An error that is safe to show to the caller of the API. */
export class RequestError extends Error {
  status: number;
  code: string;
  checkId: string | undefined;
  constructor(status: number, code: string, message: string, checkId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.checkId = checkId;
  }
}
