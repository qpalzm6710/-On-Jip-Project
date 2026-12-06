import type { ErrorResponse } from './contracts';
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
// 가입 직후 '서비스 이용 가이드'(가구 정보가 생기기 전)에서만 켜는 예시 데이터 모드. 이때만 운영에서도 예시 자료로 화면을 채운다(가이드 화면에 '예시'라고 밝힌다).
let sampleOn = false;
export const setSampleApi = (on: boolean) => { sampleOn = on; };
export const sampleApi = () => sampleOn;
export const mockEnabled = import.meta.env.DEV && import.meta.env.VITE_USE_MOCK === '1';
export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  if (!path.startsWith('/api/v1/')) throw new Error('내부 API 경로만 사용할 수 있습니다.');
  if (sampleOn || (import.meta.env.DEV && import.meta.env.VITE_USE_MOCK === '1')) {
    const { mockRequest } = await import('./mock');
    return mockRequest(path, method, body) as Promise<T>;
  }
  let response: Response;
  try {
    response = await fetch(path, { method, credentials: 'same-origin', headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new Error('연결하지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.'); }
  if (!response.ok) {
    const data = await response.json().catch(() => null) as ErrorResponse | null;
    throw new ApiError(response.status, data?.error?.code ?? 'UNKNOWN', data?.error?.message ?? '요청을 처리하지 못했습니다. 다시 시도해 주세요.');
  }
  return response.status === 204 ? undefined as T : response.json();
}
export const messageOf = (error: unknown) => error instanceof Error ? error.message : '다시 시도해 주세요.';
export const authRequired = (error: unknown) => error instanceof ApiError && error.status === 401 && error.code === 'AUTH_REQUIRED';
