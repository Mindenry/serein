import { randomBytes } from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';

/**
 * Argon2id password hashing via hash-wasm (WebAssembly).
 * Produces and verifies standard PHC strings (`$argon2id$v=19$m=19456,t=2,p=1$...`),
 * compatible with hashes produced by the node-argon2 defaults used previously.
 * Using a WASM implementation keeps the API portable across Node runtimes and
 * serverless bundles without native binaries.
 */
const PARAMS = {
  parallelism: 1,
  iterations: 2,
  memorySize: 19456,
  hashLength: 32,
} as const;

export async function hashPassword(password: string): Promise<string> {
  return argon2id({
    password,
    salt: randomBytes(16),
    ...PARAMS,
    outputType: 'encoded',
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2Verify({ password, hash });
  } catch {
    return false;
  }
}
