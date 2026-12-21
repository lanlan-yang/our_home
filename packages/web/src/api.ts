import {
  API_BASE_PATH,
  HEALTH_PATH,
  HealthResponseSchema,
  TownResponseSchema,
  type HealthResponse,
  type Town,
} from '@our-town/protocol';

export async function fetchHealth(signal: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(HEALTH_PATH, { signal, headers: { accept: 'application/json' } });
  const body: unknown = await response.json();
  return HealthResponseSchema.parse(body);
}

export async function fetchTown(signal: AbortSignal): Promise<Town> {
  const response = await fetch(`${API_BASE_PATH}/town`, {
    signal,
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`小镇数据不可用（HTTP ${String(response.status)}）`);
  }
  const body: unknown = await response.json();
  return TownResponseSchema.parse(body).town;
}
