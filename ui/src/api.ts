import type { ApiError } from '../../contracts/evidence';

export class ApiFailure extends Error {
  readonly status: number;
  readonly checkId?: string;
  readonly code?: string;
  constructor(message: string, status = 0, checkId?: string, code?: string) {
    super(message);
    this.status = status;
    this.checkId = checkId;
    this.code = code;
  }
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiFailure('Cannot reach the Mtool backend.');
  }
  if (!response.ok) {
    let error: ApiError;
    try {
      error = (await response.json()) as ApiError;
    } catch {
      throw new ApiFailure('Cannot read the backend response. Start or check the local server, then retry.');
    }
    throw new ApiFailure(error.error.message, response.status, error.error.check_id, error.error.code);
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiFailure('Cannot read the backend response. Start or check the local server, then retry.');
  }
}

export function post<T>(path: string, body: unknown = {}) {
  return request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
