// ============================================================================
// 自定义错误类型
// ============================================================================

/** API 错误基类 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string
  ) {
    super(message);
    this.name = 'ApiError';
  }

  toJSON() {
    return {
      error: {
        message: this.message,
        type: this.name,
        code: this.code,
      },
    };
  }
}

/** 认证错误 */
export class AuthenticationError extends ApiError {
  constructor(message = 'Authentication required') {
    super(401, message, 'authentication_error');
    this.name = 'AuthenticationError';
  }
}

/** 授权错误 */
export class AuthorizationError extends ApiError {
  constructor(message = 'Permission denied') {
    super(403, message, 'authorization_error');
    this.name = 'AuthorizationError';
  }
}

/** 资源未找到 */
export class NotFoundError extends ApiError {
  constructor(message = 'Resource not found') {
    super(404, message, 'not_found');
    this.name = 'NotFoundError';
  }
}

/** 请求无效 */
export class BadRequestError extends ApiError {
  constructor(message = 'Bad request') {
    super(400, message, 'bad_request');
    this.name = 'BadRequestError';
  }
}

/** 配额超限 */
export class QuotaExceededError extends ApiError {
  constructor(message = 'Daily quota exceeded') {
    super(429, message, 'quota_exceeded');
    this.name = 'QuotaExceededError';
  }
}

/** 上游服务错误 */
export class UpstreamError extends ApiError {
  constructor(
    status: number,
    message: string,
    public readonly upstream?: string
  ) {
    super(status, message, 'upstream_error');
    this.name = 'UpstreamError';
  }
}

/** 所有渠道不可用 */
export class AllChannelsFailedError extends ApiError {
  constructor(message = 'All channels failed or unavailable') {
    super(502, message, 'all_channels_failed');
    this.name = 'AllChannelsFailedError';
  }
}

/** 模型未找到 */
export class ModelNotFoundError extends ApiError {
  constructor(model: string) {
    super(404, `Model not found: ${model}`, 'model_not_found');
    this.name = 'ModelNotFoundError';
  }
}

/** 协议不支持 */
export class UnsupportedProtocolError extends ApiError {
  constructor(protocol: string) {
    super(400, `Unsupported protocol: ${protocol}`, 'unsupported_protocol');
    this.name = 'UnsupportedProtocolError';
  }
}
