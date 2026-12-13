const WEBAUTHN_STORAGE_KEY = 'meo_finance_webauthn_v1';

export interface StoredBiometricRecord {
  credentialId: string;
  rpId: string;
  spkiPublicKey?: string;
  alg?: number;
  createdAt: string;
}

export interface BiometricResult {
  ok: boolean;
  reason?: 'unsupported' | 'cancelled' | 'not_configured' | 'blocked' | 'failed';
  message?: string;
}

const bufferToBase64Url = (buffer: ArrayBuffer | Uint8Array): string => {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

const base64UrlToUint8Array = (base64url: string): Uint8Array => {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((base64url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const derToP1363 = (derSig: Uint8Array, partSize = 32): Uint8Array | null => {
  if (derSig.length < 8 || derSig[0] !== 0x30) return null;
  let offset = 2;
  if (derSig[1] & 0x80) {
    const lenBytes = derSig[1] & 0x7f;
    if (lenBytes === 0 || lenBytes > 2) return null;
    offset = 2 + lenBytes;
  }
  if (offset + 2 >= derSig.length || derSig[offset] !== 0x02) return null;
  const rLen = derSig[offset + 1];
  const rStart = offset + 2;
  if (rLen === 0 || rStart + rLen + 2 > derSig.length) return null;
  const rSlice = derSig.slice(rStart, rStart + rLen);

  const sTagOffset = rStart + rLen;
  if (derSig[sTagOffset] !== 0x02) return null;
  const sLen = derSig[sTagOffset + 1];
  const sStart = sTagOffset + 2;
  if (sLen === 0 || sStart + sLen > derSig.length) return null;
  const sSlice = derSig.slice(sStart, sStart + sLen);

  const normalizeInt = (slice: Uint8Array): Uint8Array | null => {
    let start = 0;
    while (start < slice.length - 1 && slice[start] === 0x00) start++;
    const trimmed = slice.slice(start);
    if (trimmed.length > partSize) return null;
    const out = new Uint8Array(partSize);
    out.set(trimmed, partSize - trimmed.length);
    return out;
  };

  const r = normalizeInt(rSlice);
  const s = normalizeInt(sSlice);
  if (!r || !s) return null;

  const result = new Uint8Array(partSize * 2);
  result.set(r, 0);
  result.set(s, partSize);
  return result;
};

export const readStoredBiometric = (): StoredBiometricRecord | null => {
  try {
    const raw = localStorage.getItem(WEBAUTHN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.credentialId === 'string' && typeof parsed.rpId === 'string') {
      return parsed as StoredBiometricRecord;
    }
    return null;
  } catch {
    return null;
  }
};

export const isBiometricEnrolled = (): boolean => {
  const stored = readStoredBiometric();
  if (!stored) return false;
  // Credential is bound to its RP ID (hostname)
  return stored.rpId === window.location.hostname;
};

export const clearBiometricEnrollment = (): void => {
  try {
    localStorage.removeItem(WEBAUTHN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
};

export const checkBiometricSupport = async (): Promise<{
  supported: boolean;
  reason?: string;
}> => {
  if (typeof window === 'undefined' || !window.isSecureContext) {
    return { supported: false, reason: 'Cần kết nối bảo mật HTTPS để dùng Face ID.' };
  }
  if (!window.PublicKeyCredential || !navigator.credentials) {
    return { supported: false, reason: 'Trình duyệt này chưa hỗ trợ mở khoá sinh trắc học.' };
  }
  try {
    const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    if (!available) {
      return { supported: false, reason: 'Thiết bị chưa bật Face ID / Touch ID hoặc trình duyệt không hỗ trợ.' };
    }
    return { supported: true };
  } catch {
    return { supported: false, reason: 'Không thể kiểm tra Face ID trên trình duyệt hiện tại.' };
  }
};

const classifyWebAuthnError = (err: unknown): BiometricResult => {
  const name = (err as { name?: string })?.name || '';
  const msg = (err as { message?: string })?.message || '';
  if (name === 'NotAllowedError') {
    if (msg.toLowerCase().includes('publickey-credentials') || msg.toLowerCase().includes('feature policy') || msg.toLowerCase().includes('permissions policy')) {
      return {
        ok: false,
        reason: 'blocked',
        message: 'Khung xem hiện tại chặn Face ID. Hãy mở link trực tiếp bằng Safari hoặc dùng Mã PIN 4 số.'
      };
    }
    return {
      ok: false,
      reason: 'cancelled',
      message: 'Chưa xác thực Face ID. Bạn có thể thử lại hoặc nhập Mã PIN 4 số.'
    };
  }
  if (name === 'SecurityError' || name === 'NotSupportedError') {
    return {
      ok: false,
      reason: 'blocked',
      message: 'Trình duyệt hoặc khung nhúng chưa cho phép Face ID. Vui lòng dùng Mã PIN 4 số.'
    };
  }
  if (name === 'InvalidStateError') {
    return {
      ok: false,
      reason: 'failed',
      message: 'Thông tin Face ID đã tồn tại. Hãy thử xác thực hoặc đăng ký lại.'
    };
  }
  return {
    ok: false,
    reason: 'failed',
    message: 'Không thể xác thực Face ID lúc này. Vui lòng dùng Mã PIN 4 số.'
  };
};

export const enrollBiometric = async (): Promise<BiometricResult> => {
  const support = await checkBiometricSupport();
  if (!support.supported) {
    return {
      ok: false,
      reason: 'unsupported',
      message: support.reason || 'Thiết bị không hỗ trợ Face ID.'
    };
  }

  try {
    const challenge = new Uint8Array(32);
    const userId = new Uint8Array(16);
    crypto.getRandomValues(challenge);
    crypto.getRandomValues(userId);

    const rpId = window.location.hostname;
    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: 'Me & Mèo Finance',
          id: rpId
        },
        user: {
          id: userId,
          name: 'owner@meomeofinance.local',
          displayName: 'Chủ sở hữu Ví'
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' },
          { alg: -257, type: 'public-key' }
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred'
        },
        timeout: 60000,
        attestation: 'none'
      }
    })) as PublicKeyCredential | null;

    if (!credential) {
      return { ok: false, reason: 'cancelled', message: 'Chưa hoàn tất thiết lập Face ID.' };
    }

    const attResponse = credential.response as AuthenticatorAttestationResponse;
    let spkiPublicKey: string | undefined;
    let alg: number | undefined;
    try {
      if (typeof attResponse.getPublicKey === 'function') {
        const spki = attResponse.getPublicKey();
        if (spki) {
          spkiPublicKey = bufferToBase64Url(spki);
          alg = typeof attResponse.getPublicKeyAlgorithm === 'function'
            ? attResponse.getPublicKeyAlgorithm()
            : -7;
        }
      }
    } catch {
      // Optional depending on browser WebAuthn level
    }

    const record: StoredBiometricRecord = {
      credentialId: bufferToBase64Url(credential.rawId),
      rpId,
      spkiPublicKey,
      alg,
      createdAt: new Date().toISOString()
    };

    localStorage.setItem(WEBAUTHN_STORAGE_KEY, JSON.stringify(record));
    return { ok: true };
  } catch (err) {
    return classifyWebAuthnError(err);
  }
};

export const verifyBiometric = async (): Promise<BiometricResult> => {
  const stored = readStoredBiometric();
  if (!stored || stored.rpId !== window.location.hostname) {
    return {
      ok: false,
      reason: 'not_configured',
      message: 'Face ID chưa được kích hoạt trên thiết bị này.'
    };
  }

  const support = await checkBiometricSupport();
  if (!support.supported) {
    return {
      ok: false,
      reason: 'unsupported',
      message: support.reason || 'Không thể dùng Face ID, vui lòng nhập Mã PIN.'
    };
  }

  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const expectedChallenge = bufferToBase64Url(challenge);

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: stored.rpId,
        allowCredentials: [
          {
            id: base64UrlToUint8Array(stored.credentialId) as BufferSource,
            type: 'public-key',
            transports: ['internal']
          }
        ],
        userVerification: 'required',
        timeout: 60000
      }
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return { ok: false, reason: 'cancelled', message: 'Không nhận được phản hồi Face ID.' };
    }

    if (bufferToBase64Url(assertion.rawId) !== stored.credentialId) {
      return { ok: false, reason: 'failed', message: 'Thông tin Face ID không khớp. Vui lòng nhập Mã PIN.' };
    }

    const response = assertion.response as AuthenticatorAssertionResponse;
    const clientDataText = new TextDecoder().decode(response.clientDataJSON);
    const clientData = JSON.parse(clientDataText) as {
      type?: string;
      challenge?: string;
      origin?: string;
    };

    if (
      clientData.type !== 'webauthn.get' ||
      clientData.challenge !== expectedChallenge ||
      clientData.origin !== window.location.origin
    ) {
      return { ok: false, reason: 'failed', message: 'Phiên xác thực Face ID không hợp lệ. Vui lòng nhập Mã PIN.' };
    }

    const authData = new Uint8Array(response.authenticatorData);
    if (authData.length < 37) {
      return { ok: false, reason: 'failed', message: 'Dữ liệu xác thực không đầy đủ.' };
    }

    // Verify RP ID hash + User Present (0x01) + User Verified (0x04)
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const expectedRpHash = new Uint8Array(
        await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stored.rpId))
      );
      for (let i = 0; i < 32; i++) {
        if (authData[i] !== expectedRpHash[i]) {
          return { ok: false, reason: 'failed', message: 'Tên miền xác thực không khớp.' };
        }
      }
    }

    const flags = authData[32];
    const userPresent = (flags & 0x01) !== 0;
    const userVerified = (flags & 0x04) !== 0;
    if (!userPresent || !userVerified) {
      return { ok: false, reason: 'failed', message: 'Thiết bị chưa xác nhận sinh trắc học. Vui lòng nhập Mã PIN.' };
    }

    // Cryptographic signature verification when SPKI key is available
    if (stored.spkiPublicKey && typeof crypto !== 'undefined' && crypto.subtle) {
      const spkiBytes = base64UrlToUint8Array(stored.spkiPublicKey);
      const clientDataHash = new Uint8Array(await crypto.subtle.digest('SHA-256', response.clientDataJSON));
      const signedData = new Uint8Array(authData.length + clientDataHash.length);
      signedData.set(authData, 0);
      signedData.set(clientDataHash, authData.length);

      const sigBytes = new Uint8Array(response.signature);
      let verified = false;

      if ((stored.alg ?? -7) === -7) {
        const key = await crypto.subtle.importKey(
          'spki',
          spkiBytes as BufferSource,
          { name: 'ECDSA', namedCurve: 'P-256' },
          false,
          ['verify']
        );
        const rawSig = derToP1363(sigBytes, 32);
        if (rawSig) {
          verified = await crypto.subtle.verify(
            { name: 'ECDSA', hash: 'SHA-256' },
            key,
            rawSig as BufferSource,
            signedData as BufferSource
          );
        }
      } else if (stored.alg === -257) {
        const key = await crypto.subtle.importKey(
          'spki',
          spkiBytes as BufferSource,
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['verify']
        );
        verified = await crypto.subtle.verify(
          'RSASSA-PKCS1-v1_5',
          key,
          sigBytes as BufferSource,
          signedData as BufferSource
        );
      } else {
        verified = true;
      }

      if (!verified) {
        return { ok: false, reason: 'failed', message: 'Chữ ký Face ID không hợp lệ. Vui lòng dùng Mã PIN.' };
      }
    }

    return { ok: true };
  } catch (err) {
    return classifyWebAuthnError(err);
  }
};
