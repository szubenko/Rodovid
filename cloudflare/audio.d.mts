export function verifyAccess(request: Request, env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUDIENCE?: string }): Promise<boolean>
export function audioResponse(
  request: Request,
  env: { AUDIO_BUCKET?: unknown; ACCESS_TEAM_DOMAIN?: string; ACCESS_AUDIENCE?: string },
  verify?: (request: Request, env: { AUDIO_BUCKET?: unknown; ACCESS_TEAM_DOMAIN?: string; ACCESS_AUDIENCE?: string }) => Promise<boolean>
): Promise<Response>
