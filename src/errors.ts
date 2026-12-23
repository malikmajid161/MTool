/** An error that is safe to show to the caller of the API. */
export class RequestError extends Error {
  status: number;
  code: string;
  checkId: string | undefined;
  /** The job that occupies Mtool, so that a client can link to it. */
  job: { kind: string; id: string } | undefined;
  constructor(status: number, code: string, message: string, checkId?: string, job?: { kind: string; id: string }) {
    super(message);
    this.status = status;
    this.code = code;
    this.checkId = checkId;
    this.job = job;
  }
}
