import { createHmac } from 'node:crypto';
import {
  CognitoIdentityProviderClient,
  SignUpCommand,
  ConfirmSignUpCommand,
  ResendConfirmationCodeCommand,
  InitiateAuthCommand,
  GetUserCommand,
  GetTokensFromRefreshTokenCommand,
  RevokeTokenCommand,
  ForgotPasswordCommand,
  ConfirmForgotPasswordCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import type { ApiConfig } from '../../config/env.js';
import { AppError } from '../errors.js';
export function createIdentityProvider(config: ApiConfig) {
  const client = new CognitoIdentityProviderClient({
    region: config.AWS_REGION,
    maxAttempts: 1,
  });
  const hash = (username: string) =>
    createHmac('sha256', config.COGNITO_CLIENT_SECRET)
      .update(username + config.COGNITO_CLIENT_ID)
      .digest('base64');
  const params = (email: string) => ({
    ClientId: config.COGNITO_CLIENT_ID,
    Username: email,
    SecretHash: hash(email),
  });
  const options = () => ({
    abortSignal: AbortSignal.timeout(config.AUTH_PROVIDER_TIMEOUT_MS),
  });
  async function call<T>(operation: () => Promise<T>): Promise<T> {
    if (
      config.COGNITO_CLIENT_SECRET.includes('REPLACE_') ||
      config.COGNITO_CLIENT_ID.includes('placeholder')
    )
      throw new AppError(503, 'AUTH_NOT_CONFIGURED');
    try {
      return await operation();
    } catch (e) {
      const name = e instanceof Error ? e.name : '';
      if (['NotAuthorizedException', 'UserNotFoundException'].includes(name))
        throw new AppError(401, 'INVALID_CREDENTIALS');
      if (name === 'UserNotConfirmedException')
        throw new AppError(409, 'EMAIL_NOT_VERIFIED');
      if (name === 'CodeMismatchException')
        throw new AppError(400, 'INVALID_VERIFICATION_CODE');
      if (name === 'ExpiredCodeException')
        throw new AppError(400, 'VERIFICATION_CODE_EXPIRED');
      if (
        name === 'InvalidPasswordException' ||
        name === 'InvalidParameterException'
      )
        throw new AppError(400, 'AUTH_POLICY_REJECTED');
      if (name === 'PasswordResetRequiredException')
        throw new AppError(409, 'PASSWORD_RESET_REQUIRED');
      if (['TooManyRequestsException', 'LimitExceededException'].includes(name))
        throw new AppError(429, 'RATE_LIMITED');
      if (name === 'UsernameExistsException')
        throw new AppError(409, 'ACCOUNT_EXISTS');
      throw new AppError(503, 'AUTHENTICATION_UNAVAILABLE');
    }
  }
  return {
    register: (email: string, password: string, name: string) =>
      call(() =>
        client.send(
          new SignUpCommand({
            ...params(email),
            Password: password,
            UserAttributes: [
              { Name: 'email', Value: email },
              { Name: 'name', Value: name },
            ],
          }),
          options(),
        ),
      ),
    verify: (email: string, code: string) =>
      call(() =>
        client.send(
          new ConfirmSignUpCommand({
            ...params(email),
            ConfirmationCode: code,
          }),
          options(),
        ),
      ),
    resend: (email: string) =>
      call(() =>
        client.send(
          new ResendConfirmationCodeCommand(params(email)),
          options(),
        ),
      ),
    login: (email: string, password: string) =>
      call(() =>
        client.send(
          new InitiateAuthCommand({
            ClientId: config.COGNITO_CLIENT_ID,
            AuthFlow: 'USER_PASSWORD_AUTH',
            AuthParameters: {
              USERNAME: email,
              PASSWORD: password,
              SECRET_HASH: hash(email),
            },
          }),
          options(),
        ),
      ),
    profile: (accessToken: string) =>
      call(() =>
        client.send(
          new GetUserCommand({ AccessToken: accessToken }),
          options(),
        ),
      ),
    refresh: (refreshToken: string) =>
      call(() =>
        client.send(
          new GetTokensFromRefreshTokenCommand({
            ClientId: config.COGNITO_CLIENT_ID,
            ClientSecret: config.COGNITO_CLIENT_SECRET,
            RefreshToken: refreshToken,
          }),
          options(),
        ),
      ),
    revoke: (refreshToken: string) =>
      call(() =>
        client.send(
          new RevokeTokenCommand({
            ClientId: config.COGNITO_CLIENT_ID,
            ClientSecret: config.COGNITO_CLIENT_SECRET,
            Token: refreshToken,
          }),
          options(),
        ),
      ),
    forgot: (email: string) =>
      call(() =>
        client.send(new ForgotPasswordCommand(params(email)), options()),
      ),
    reset: (email: string, code: string, password: string) =>
      call(() =>
        client.send(
          new ConfirmForgotPasswordCommand({
            ...params(email),
            ConfirmationCode: code,
            Password: password,
          }),
          options(),
        ),
      ),
    close: () => client.destroy(),
  };
}
export type IdentityProvider = ReturnType<typeof createIdentityProvider>;
