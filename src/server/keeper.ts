/** a key shorter than this could be guessed, and is treated as no key at all */
const SHORTEST = 24

/**
 * True if a request carries the operator's key. The key is a secret of the deployment (KEEPER_KEY); where none is set,
 * nobody is let in. Both sides are hashed before they are compared, so the time it takes says nothing about how close a guess was.
 */
export async function isKeeper(key: string | undefined, header: string | null): Promise<boolean> {
  if (!key || key.length < SHORTEST || !header?.startsWith('Bearer ')) return false
  const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  const [a, b] = await Promise.all([digest(key), digest(header.slice(7))])
  let off = 0
  for (let i = 0; i < a.length; i++) off |= a[i] ^ b[i]
  return off === 0
}
