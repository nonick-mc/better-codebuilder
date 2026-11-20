import {
  createCipheriv,
  createDecipheriv,
  createECDH,
  createHash,
  randomBytes,
} from "node:crypto";

export type CipherMode = "cfb8" | "cfb" | "cfb128";

// 生の EC 公開点 (97 バイト) を SPKI DER にするための固定ヘッダー (secp384r1)。
// Minecraft とのやり取りは SPKI DER の Base64、Node の ECDH が扱うのは生の点。
const SPKI_HEADER = Buffer.from(
  "3076301006072a8648ce3d020106052b81040022036200",
  "hex",
);
const toSpki = (rawPoint: Buffer) => Buffer.concat([SPKI_HEADER, rawPoint]);
const fromSpki = (spki: Buffer) => spki.subarray(SPKI_HEADER.length);

/** 共有の秘密から AES-256 の鍵と IV を作る。key = SHA-256(salt + secret)、IV = key の先頭 16 バイト */
export function deriveKey(salt: Buffer, secret: Buffer) {
  const key = createHash("sha256")
    .update(Buffer.concat([salt, secret]))
    .digest();
  return { key, iv: key.subarray(0, 16) };
}

type Transform = (data: Buffer) => Buffer;

/**
 * AES-256-CFB8 を AES-ECB で自前実装する。
 * Electron (BoringSSL) の crypto は aes-256-cfb8 を持たないため。
 * 状態 (シフトレジスタ) はメッセージをまたいで持ち越す。
 */
export function createCfb8(
  key: Buffer,
  iv: Buffer,
  direction: "encrypt" | "decrypt",
): Transform {
  const ecb = createCipheriv("aes-256-ecb", key, null);
  ecb.setAutoPadding(false);
  const reg = Buffer.from(iv);
  return (data) => {
    const out = Buffer.alloc(data.length);
    for (let i = 0; i < data.length; i++) {
      const input = data[i] as number;
      const output = input ^ (ecb.update(reg)[0] as number);
      out[i] = output;
      reg.copyWithin(0, 1);
      reg[15] = direction === "encrypt" ? output : input;
    }
    return out;
  };
}

function createTransform(
  mode: CipherMode,
  key: Buffer,
  iv: Buffer,
  direction: "encrypt" | "decrypt",
) {
  if (mode === "cfb8") return createCfb8(key, iv, direction);
  // cfb / cfb128 は同じ (128 ビットブロックの CFB)
  const c =
    direction === "encrypt"
      ? createCipheriv("aes-256-cfb", key, iv)
      : createDecipheriv("aes-256-cfb", key, iv);
  return (data: Buffer) => c.update(data);
}

/** ECDH 鍵ペア + 送信用/受信用の暗号状態 */
export class Encryption {
  readonly salt = randomBytes(16);
  private readonly ecdh = createECDH("secp384r1");
  private readonly rawPublicKey = this.ecdh.generateKeys();
  private encryptFn: Transform | null = null;
  private decryptFn: Transform | null = null;

  /** SPKI DER の Base64 */
  get publicKey() {
    return toSpki(this.rawPublicKey).toString("base64");
  }

  get saltBase64() {
    return this.salt.toString("base64");
  }

  /** 相手の公開鍵 (SPKI DER の Base64) を受け取り、暗号を使える状態にする */
  complete(mode: CipherMode, peerPublicKeyBase64: string) {
    const peer = fromSpki(Buffer.from(peerPublicKeyBase64, "base64"));
    const { key, iv } = deriveKey(this.salt, this.ecdh.computeSecret(peer));
    this.encryptFn = createTransform(mode, key, iv, "encrypt");
    this.decryptFn = createTransform(mode, key, iv, "decrypt");
  }

  encrypt(text: string): Buffer {
    if (!this.encryptFn) throw new Error("暗号化が初期化されていません");
    return this.encryptFn(Buffer.from(text, "utf8"));
  }

  decrypt(data: Buffer): string {
    if (!this.decryptFn) throw new Error("暗号化が初期化されていません");
    return this.decryptFn(data).toString("utf8");
  }
}
