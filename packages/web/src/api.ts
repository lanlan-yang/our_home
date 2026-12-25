import {
  API_BASE_PATH,
  AUTH_ACTIVATE_PATH,
  ActivateResponseSchema,
  ApiErrorSchema,
  HEALTH_PATH,
  HealthResponseSchema,
  ME_AVATAR_PATH,
  ME_PATH,
  MeResponseSchema,
  TownResponseSchema,
  type ApiErrorCode,
  type BakedCharacterId,
  type HealthResponse,
  type Resident,
  type Town,
} from '@our-town/protocol';

/** 服务端返回的可理解错误：保留稳定错误码，界面可按错误码或提示文案展示。 */
export class ApiRequestError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  constructor(code: ApiErrorCode, message: string, status: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.code = code;
    this.status = status;
  }
}

async function toApiError(response: Response): Promise<ApiRequestError> {
  try {
    const parsed = ApiErrorSchema.safeParse(await response.json());
    if (parsed.success) {
      return new ApiRequestError(parsed.data.error, parsed.data.message, response.status);
    }
  } catch {
    // 非 JSON 错误响应按通用失败处理。
  }
  return new ApiRequestError(
    'internal_error',
    `请求失败（HTTP ${String(response.status)}）`,
    response.status,
  );
}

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

/** 查询当前登录镇民；未登录（401）返回 null，由界面进入登录页。 */
export async function fetchIdentity(signal: AbortSignal): Promise<Resident | null> {
  const response = await fetch(ME_PATH, { signal, headers: { accept: 'application/json' } });
  if (response.status === 401) {
    return null;
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  const body: unknown = await response.json();
  return MeResponseSchema.parse(body).resident;
}

/** 仅提交一次性登录码；首次激活时附带要设置的唯一昵称与骨架化身 id。令牌由服务端写入 HttpOnly Cookie。 */
export async function activateWithCode(input: {
  code: string;
  nickname?: string;
  avatar?: BakedCharacterId;
}): Promise<Resident> {
  const payload: { code: string; nickname?: string; avatar?: BakedCharacterId } = {
    code: input.code,
  };
  if (input.nickname !== undefined) {
    payload.nickname = input.nickname;
  }
  if (input.avatar !== undefined) {
    payload.avatar = input.avatar;
  }
  const response = await fetch(AUTH_ACTIVATE_PATH, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw await toApiError(response);
  }
  const body: unknown = await response.json();
  return ActivateResponseSchema.parse(body).resident;
}

/** “我的形象”：提交所选骨架化身 id，服务端校验并持久保存。 */
export async function updateAvatar(avatar: BakedCharacterId): Promise<Resident> {
  const response = await fetch(ME_AVATAR_PATH, {
    method: 'PUT',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ avatar }),
  });
  if (!response.ok) {
    throw await toApiError(response);
  }
  const body: unknown = await response.json();
  return MeResponseSchema.parse(body).resident;
}
