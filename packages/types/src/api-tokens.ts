export interface ApiToken {
  id: number;
  name: string;
  createdAt: Date;
  lastUsedAt?: Date;
}

export interface CreateTokenRequest {
  name: string;
}

export interface CreateTokenResponse {
  token: string;
  tokenInfo: {
    id: number;
    name: string;
    createdAt: Date;
  };
}

export interface ListTokensResponse {
  tokens: ApiToken[];
}

export interface ValidateTokenResponse {
  valid: boolean;
  user_id?: number;
  token_id?: number;
}
