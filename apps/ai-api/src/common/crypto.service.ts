import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';

let argon2Lib: typeof import('argon2') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  argon2Lib = require('argon2');
} catch {
  argon2Lib = null;
}

@Injectable()
export class CryptoService {
  private readonly encryptionKey: Buffer;

  constructor() {
    const raw = process.env.MASTER_ENCRYPTION_KEY ?? 'dev-only-32-byte-master-key-12345';
    this.encryptionKey = crypto.createHash('sha256').update(raw).digest();
  }

  async hashPassword(password: string): Promise<string> {
    if (argon2Lib) {
      return argon2Lib.hash(password, {
        type: argon2Lib.argon2id,
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
      });
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
    return `$scrypt$${salt}$${derived}`;
  }

  async verifyPassword(hash: string, password: string): Promise<boolean> {
    try {
      if (hash.startsWith('$scrypt$')) {
        const [, , salt, expectedHex] = hash.split('$');
        const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
        return crypto.timingSafeEqual(derived, Buffer.from(expectedHex, 'hex'));
      }
      if (argon2Lib) {
        return await argon2Lib.verify(hash, password);
      }
      return false;
    } catch {
      return false;
    }
  }

  encryptSecret(plaintext: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
  }

  decryptSecret(ciphertext: string): string {
    const parts = ciphertext.split('.');
    if (parts.length !== 3) {
      throw new Error('Invalid encrypted secret format');
    }
    const [ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const encrypted = Buffer.from(dataB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.encryptionKey, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  }

  generateRandomToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString('hex');
  }
}
