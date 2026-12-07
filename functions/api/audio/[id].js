import { audioResponse } from '../../../cloudflare/audio.mjs'

export function onRequest({ request, env }) {
  return audioResponse(request, env)
}
