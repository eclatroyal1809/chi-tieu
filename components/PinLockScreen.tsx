import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'motion/react';
import {
  checkBiometricSupport,
  enrollBiometric,
  isBiometricEnrolled,
  verifyBiometric,
} from '../utils/biometricAuth';

const PIN_STORAGE_KEY = 'meo_finance_pin_v1';
const PIN_LOCKOUT_KEY = 'meo_finance_pin_lockout_until';
const PIN_ATTEMPTS_KEY = 'meo_finance_pin_attempts';
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 30000;

interface StoredPinRecord {
  salt: string;
  hash: string;
  updatedAt: string;
}

const bytesToHex = (bytes: Uint8Array): string =>
  Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const generateSalt = (): string => {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
};

// Fallback deterministic digest if WebCrypto subtle is unavailable in a non-secure context
const fallbackDigestHex = (input: string): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + ((h1 >>> 0) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')).repeat(4);
};

const hashPinWithSalt = async (pin: string, salt: string): Promise<string> => {
  const payload = `${salt}:${pin}:meo_finance_v1`;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const data = new TextEncoder().encode(payload);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return bytesToHex(new Uint8Array(digest));
  }
  return fallbackDigestHex(payload);
};

const readStoredPin = (): StoredPinRecord | null => {
  try {
    const raw = localStorage.getItem(PIN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.salt === 'string' && typeof parsed.hash === 'string') {
      return parsed as StoredPinRecord;
    }
    return null;
  } catch {
    return null;
  }
};

export const hasPinConfigured = (): boolean => readStoredPin() !== null;

interface PinLockScreenProps {
  mode: 'unlock' | 'change';
  onSuccess: () => void;
  onCancel?: () => void;
}

type LockStage = 'verify' | 'verify-old' | 'create' | 'confirm' | 'enroll-biometric';

export const PinLockScreen: React.FC<PinLockScreenProps> = ({ mode, onSuccess, onCancel }) => {
  const existingRecord = readStoredPin();
  const initialStage: LockStage =
    mode === 'change' ? 'verify-old' : existingRecord ? 'verify' : 'create';

  const [stage, setStage] = useState<LockStage>(initialStage);
  const [digits, setDigits] = useState<string>('');
  const [draftPin, setDraftPin] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shakeTrigger, setShakeTrigger] = useState<number>(0);
  const [isChecking, setIsChecking] = useState<boolean>(false);

  // Face ID / Biometrics states
  const [biometricReady, setBiometricReady] = useState<boolean>(false);
  const [biometricBlocked, setBiometricBlocked] = useState<boolean>(false);
  const [isBiometricChecking, setIsBiometricChecking] = useState<boolean>(false);
  const [biometricHint, setBiometricHint] = useState<string | null>(null);
  const autoAttemptedRef = useRef<boolean>(false);

  const [lockoutSeconds, setLockoutSeconds] = useState<number>(() => {
    try {
      const until = Number(localStorage.getItem(PIN_LOCKOUT_KEY) || '0');
      const remaining = Math.ceil((until - Date.now()) / 1000);
      return remaining > 0 ? remaining : 0;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = setInterval(() => {
      try {
        const until = Number(localStorage.getItem(PIN_LOCKOUT_KEY) || '0');
        const remaining = Math.ceil((until - Date.now()) / 1000);
        if (remaining <= 0) {
          setLockoutSeconds(0);
          localStorage.removeItem(PIN_LOCKOUT_KEY);
          localStorage.setItem(PIN_ATTEMPTS_KEY, '0');
          setErrorMsg(null);
        } else {
          setLockoutSeconds(remaining);
        }
      } catch {
        setLockoutSeconds((s) => Math.max(0, s - 1));
      }
    }, 500);
    return () => clearInterval(timer);
  }, [lockoutSeconds]);

  const triggerError = useCallback((msg: string) => {
    setErrorMsg(msg);
    setDigits('');
    setShakeTrigger((prev) => prev + 1);
  }, []);

  const recordFailedAttempt = useCallback(() => {
    try {
      const prev = Number(localStorage.getItem(PIN_ATTEMPTS_KEY) || '0') + 1;
      localStorage.setItem(PIN_ATTEMPTS_KEY, String(prev));
      if (prev >= MAX_ATTEMPTS) {
        const until = Date.now() + LOCKOUT_MS;
        localStorage.setItem(PIN_LOCKOUT_KEY, String(until));
        setLockoutSeconds(Math.ceil(LOCKOUT_MS / 1000));
        triggerError(`Nhập sai quá ${MAX_ATTEMPTS} lần. Vui lòng chờ 30 giây.`);
        return;
      }
      triggerError(`Mã PIN chưa đúng (còn ${MAX_ATTEMPTS - prev} lần thử)`);
    } catch {
      triggerError('Mã PIN chưa đúng');
    }
  }, [triggerError]);

  const clearAttemptCounter = useCallback(() => {
    try {
      localStorage.removeItem(PIN_ATTEMPTS_KEY);
      localStorage.removeItem(PIN_LOCKOUT_KEY);
    } catch {
      // ignore storage failure
    }
  }, []);

  const handleFaceIdUnlock = useCallback(
    async (isAutoAttempt = false) => {
      if (isBiometricChecking || lockoutSeconds > 0) return;
      setIsBiometricChecking(true);
      setErrorMsg(null);
      if (!isAutoAttempt) {
        setBiometricHint('Đang xác thực Face ID...');
      }

      try {
        const res = await verifyBiometric();
        if (res.ok) {
          clearAttemptCounter();
          setDigits('');
          setBiometricHint(null);
          onSuccess();
          return;
        }

        if (res.reason === 'blocked' || res.reason === 'unsupported' || res.reason === 'not_configured') {
          setBiometricBlocked(true);
          setBiometricReady(false);
          setBiometricHint(res.message || 'Không dùng được Face ID lúc này — vui lòng nhập Mã PIN 4 số');
        } else if (isAutoAttempt && res.reason === 'cancelled') {
          // Browsers like iOS Safari often require an explicit tap before WebAuthn
          setBiometricHint('Chạm nút Face ID để quét nhanh hoặc nhập Mã PIN 4 số');
        } else {
          setBiometricHint(res.message || 'Chưa xác thực được Face ID. Vui lòng nhập Mã PIN 4 số');
        }
      } finally {
        setIsBiometricChecking(false);
      }
    },
    [clearAttemptCounter, isBiometricChecking, lockoutSeconds, onSuccess]
  );

  // Check if Face ID is enrolled & supported on verify screen, and attempt auto-unlock once
  useEffect(() => {
    if (mode !== 'unlock' || stage !== 'verify' || lockoutSeconds > 0) return;
    let cancelled = false;

    const initBiometric = async () => {
      if (!isBiometricEnrolled()) {
        setBiometricReady(false);
        return;
      }
      const support = await checkBiometricSupport();
      if (cancelled) return;
      if (!support.supported) {
        setBiometricReady(false);
        setBiometricBlocked(true);
        setBiometricHint(support.reason || 'Thiết bị không hỗ trợ Face ID — vui lòng nhập Mã PIN 4 số');
        return;
      }
      setBiometricReady(true);
      setBiometricBlocked(false);

      if (!autoAttemptedRef.current) {
        autoAttemptedRef.current = true;
        handleFaceIdUnlock(true);
      }
    };

    initBiometric();
    return () => {
      cancelled = true;
    };
  }, [handleFaceIdUnlock, lockoutSeconds, mode, stage]);

  const evaluatePin = useCallback(
    async (fullPin: string) => {
      if (isChecking || lockoutSeconds > 0) return;
      setIsChecking(true);

      try {
        if (stage === 'verify' || stage === 'verify-old') {
          const stored = readStoredPin();
          if (!stored) {
            setStage('create');
            setDigits('');
            return;
          }
          const candidateHash = await hashPinWithSalt(fullPin, stored.salt);
          if (candidateHash === stored.hash) {
            clearAttemptCounter();
            setErrorMsg(null);
            setDigits('');
            if (stage === 'verify') {
              onSuccess();
            } else {
              setStage('create');
            }
          } else {
            recordFailedAttempt();
          }
          return;
        }

        if (stage === 'create') {
          setDraftPin(fullPin);
          setDigits('');
          setErrorMsg(null);
          setStage('confirm');
          return;
        }

        if (stage === 'confirm') {
          if (fullPin !== draftPin) {
            setDraftPin('');
            setStage('create');
            triggerError('Mã PIN xác nhận không khớp. Vui lòng tạo lại.');
            return;
          }
          const salt = generateSalt();
          const hash = await hashPinWithSalt(fullPin, salt);
          const record: StoredPinRecord = {
            salt,
            hash,
            updatedAt: new Date().toISOString(),
          };
          localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(record));
          clearAttemptCounter();
          setErrorMsg(null);
          setDigits('');

          if (mode === 'unlock') {
            const support = await checkBiometricSupport();
            if (support.supported) {
              setBiometricHint(null);
              setStage('enroll-biometric');
              return;
            }
          }
          onSuccess();
        }
      } finally {
        setIsChecking(false);
      }
    },
    [clearAttemptCounter, draftPin, isChecking, lockoutSeconds, mode, onSuccess, recordFailedAttempt, stage, triggerError]
  );

  const evaluatePinRef = useRef(evaluatePin);
  evaluatePinRef.current = evaluatePin;

  useEffect(() => {
    if (digits.length !== 4 || isChecking || lockoutSeconds > 0) return;
    if (stage !== 'verify' && stage !== 'verify-old' && stage !== 'create' && stage !== 'confirm') return;
    const timer = setTimeout(() => {
      evaluatePinRef.current(digits);
    }, 90);
    return () => clearTimeout(timer);
  }, [digits, isChecking, lockoutSeconds, stage]);

  const handleDigitPress = useCallback(
    (d: string) => {
      if (isChecking || lockoutSeconds > 0 || stage === 'enroll-biometric') return;
      setErrorMsg(null);
      setDigits((prev) => (prev.length >= 4 ? prev : prev + d));
    },
    [isChecking, lockoutSeconds, stage]
  );

  const handleBackspace = useCallback(() => {
    if (isChecking || lockoutSeconds > 0 || stage === 'enroll-biometric') return;
    setErrorMsg(null);
    setDigits((prev) => prev.slice(0, -1));
  }, [isChecking, lockoutSeconds, stage]);

  const handleEnrollFaceId = async () => {
    if (isBiometricChecking) return;
    setIsBiometricChecking(true);
    setBiometricHint(null);
    try {
      const res = await enrollBiometric();
      if (res.ok) {
        onSuccess();
      } else {
        setBiometricHint(res.message);
      }
    } finally {
      setIsBiometricChecking(false);
    }
  };

  // Physical keyboard support (0-9, Backspace, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigitPress(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape' && mode === 'change' && onCancel) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBackspace, handleDigitPress, mode, onCancel]);

  if (stage === 'enroll-biometric') {
    return (
      <div className="fixed inset-0 z-[150] bg-[#f5f5f7] flex flex-col items-center justify-center px-6 pt-safe pb-safe select-none">
        <div className="w-full max-w-xs bg-white rounded-[32px] p-6 border border-black/[0.06] shadow-[0_12px_40px_rgba(0,0,0,0.06)] flex flex-col items-center text-center">
          <div className="w-16 h-16 rounded-2xl bg-[#0071e3]/10 flex items-center justify-center mb-4 text-[#0071e3]">
            <span className="material-symbols-rounded text-4xl">face</span>
          </div>

          <p className="text-[11px] font-semibold uppercase tracking-widest text-[#6e6e73] mb-1">
            Mở khoá nhanh
          </p>
          <h2 className="text-xl font-semibold tracking-tight text-[#1d1d1f]">
            Bật Face ID khi vào app?
          </h2>
          <p className="text-xs text-[#6e6e73] mt-2 leading-relaxed">
            Lần sau mở ứng dụng sẽ ưu tiên quét Face ID. Nếu không dùng được Face ID, app tự động chuyển sang Mã PIN 4 số bạn vừa tạo.
          </p>

          {biometricHint && (
            <div className="w-full mt-4 px-3.5 py-2.5 rounded-2xl bg-[#ff9500]/10 border border-[#ff9500]/25 text-[11px] font-medium text-[#b25000] leading-relaxed">
              {biometricHint}
            </div>
          )}

          <div className="w-full space-y-2.5 mt-6">
            <button
              type="button"
              disabled={isBiometricChecking}
              onClick={handleEnrollFaceId}
              className="w-full min-h-[46px] py-3 px-4 bg-[#1d1d1f] hover:bg-black text-white font-semibold rounded-full text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-60"
            >
              <span className="material-symbols-rounded text-lg">face</span>
              <span>{isBiometricChecking ? 'Đang kích hoạt Face ID...' : 'Kích hoạt Face ID'}</span>
            </button>
            <button
              type="button"
              disabled={isBiometricChecking}
              onClick={onSuccess}
              className="w-full min-h-[42px] py-2.5 px-4 bg-[#f5f5f7] hover:bg-[#e8e8ed] text-[#1d1d1f] font-medium rounded-full text-xs active:scale-[0.98] transition-all"
            >
              {biometricHint ? 'Tiếp tục bằng Mã PIN 4 số' : 'Để sau, dùng Mã PIN'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const stageHeading =
    stage === 'create'
      ? mode === 'change'
        ? 'Tạo Mã PIN mới'
        : 'Thiết lập Mã PIN 4 số'
      : stage === 'confirm'
      ? 'Xác nhận lại Mã PIN'
      : stage === 'verify-old'
      ? 'Nhập Mã PIN hiện tại'
      : biometricReady
      ? 'Mở khoá bằng Face ID hoặc PIN'
      : 'Nhập Mã PIN mở khoá';

  const stageSubtitle =
    stage === 'create'
      ? 'Chọn 4 chữ số dự phòng khi không dùng được Face ID'
      : stage === 'confirm'
      ? 'Nhập lại 4 chữ số vừa chọn để hoàn tất'
      : stage === 'verify-old'
      ? 'Xác nhận mã PIN đang dùng trước khi đặt mã mới'
      : biometricReady
      ? 'Ưu tiên Face ID · Tự chuyển sang Mã PIN 4 số nếu không quét được'
      : 'Ứng dụng được bảo vệ riêng tư mỗi lần mở lại';

  return (
    <div className="fixed inset-0 z-[150] bg-[#f5f5f7] flex flex-col items-center justify-center px-6 pt-safe pb-safe select-none">
      <div className="w-full max-w-xs flex flex-col items-center text-center">
        {/* Apple Lock / Face ID Icon */}
        <div className="w-14 h-14 rounded-2xl bg-white border border-black/[0.06] shadow-[0_6px_24px_rgba(0,0,0,0.05)] flex items-center justify-center mb-4 text-[#1d1d1f]">
          <span className={`material-symbols-rounded text-2xl ${isBiometricChecking ? 'text-[#0071e3] animate-pulse' : ''}`}>
            {stage === 'create' || stage === 'confirm'
              ? 'verified_user'
              : biometricReady && !biometricBlocked
              ? 'face'
              : 'lock'}
          </span>
        </div>

        <p className="text-[11px] font-semibold uppercase tracking-widest text-[#6e6e73] mb-1">
          Me & Mèo Finance
        </p>
        <h2 className="text-xl font-semibold tracking-tight text-[#1d1d1f]">{stageHeading}</h2>
        <p className="text-xs text-[#6e6e73] mt-1.5 min-h-[32px] leading-relaxed">{stageSubtitle}</p>

        {/* Primary Face ID Action Pill (when enrolled & supported) */}
        {stage === 'verify' && biometricReady && !biometricBlocked && lockoutSeconds === 0 && (
          <button
            type="button"
            disabled={isBiometricChecking || isChecking}
            onClick={() => handleFaceIdUnlock(false)}
            className="mt-3 px-4 py-2 rounded-full bg-white border border-black/[0.08] shadow-[0_2px_10px_rgba(0,0,0,0.04)] text-xs font-semibold text-[#0071e3] flex items-center gap-1.5 hover:bg-[#fafafa] active:scale-95 transition-all disabled:opacity-60"
          >
            <span className="material-symbols-rounded text-base">face</span>
            <span>{isBiometricChecking ? 'Đang quét Face ID...' : 'Mở khoá bằng Face ID'}</span>
          </button>
        )}

        {/* 4-Dot Passcode Indicator */}
        <motion.div
          key={shakeTrigger}
          animate={shakeTrigger > 0 ? { x: [0, -10, 10, -8, 8, -4, 0] } : undefined}
          transition={{ duration: 0.35 }}
          className="flex items-center justify-center gap-4 my-5"
        >
          {[0, 1, 2, 3].map((idx) => {
            const filled = idx < digits.length;
            return (
              <div
                key={idx}
                className={`w-4 h-4 rounded-full transition-all duration-150 ${
                  filled
                    ? 'bg-[#1d1d1f] scale-110'
                    : 'bg-white border-2 border-black/15'
                }`}
              />
            );
          })}
        </motion.div>

        {/* Error / Biometric Fallback / Lockout Feedback */}
        <div className="min-h-[28px] mb-3.5 flex items-center justify-center px-2">
          {lockoutSeconds > 0 ? (
            <p className="text-xs font-semibold text-[#ff3b30] tabular-nums">
              Đã tạm khoá · Thử lại sau {lockoutSeconds} giây
            </p>
          ) : errorMsg ? (
            <p className="text-xs font-semibold text-[#ff3b30]">{errorMsg}</p>
          ) : biometricHint ? (
            <p className="text-[11px] font-medium text-[#6e6e73] leading-snug">{biometricHint}</p>
          ) : (
            <span className="text-[11px] text-[#6e6e73]">
              {stage === 'confirm' ? 'Bước 2/2' : stage === 'create' ? 'Bước 1/2' : 'Bảo mật cục bộ trên thiết bị'}
            </span>
          )}
        </div>

        {/* 3x4 Tactile Apple Numeric Keypad */}
        <div className="grid grid-cols-3 gap-3.5 w-full max-w-[264px]">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
            <button
              key={num}
              type="button"
              disabled={lockoutSeconds > 0 || isChecking}
              onClick={() => handleDigitPress(num)}
              className="w-[72px] h-[72px] mx-auto rounded-full bg-white border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.03)] text-2xl font-semibold text-[#1d1d1f] tabular-nums flex items-center justify-center hover:bg-[#fafafa] active:scale-90 active:bg-[#1d1d1f] active:text-white transition-all disabled:opacity-40"
            >
              {num}
            </button>
          ))}

          {/* Bottom-left slot: Cancel (change mode), Back (confirm), or Face ID retry (verify) */}
          <div className="w-[72px] h-[72px] mx-auto flex items-center justify-center">
            {mode === 'change' && onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="text-xs font-semibold text-[#6e6e73] hover:text-[#1d1d1f] px-3 py-2 rounded-full active:scale-95 transition-all"
              >
                Huỷ
              </button>
            ) : stage === 'confirm' ? (
              <button
                type="button"
                onClick={() => {
                  setStage('create');
                  setDraftPin('');
                  setDigits('');
                  setErrorMsg(null);
                }}
                className="text-xs font-semibold text-[#0071e3] px-2 py-2 rounded-full active:scale-95 transition-all"
              >
                Nhập lại
              </button>
            ) : stage === 'verify' && biometricReady && !biometricBlocked ? (
              <button
                type="button"
                disabled={lockoutSeconds > 0 || isBiometricChecking || isChecking}
                onClick={() => handleFaceIdUnlock(false)}
                aria-label="Mở khoá bằng Face ID"
                title="Mở khoá bằng Face ID"
                className="w-[72px] h-[72px] rounded-full flex items-center justify-center text-[#0071e3] hover:bg-[#0071e3]/10 active:scale-90 transition-all disabled:opacity-40"
              >
                <span className="material-symbols-rounded text-2xl">face</span>
              </button>
            ) : null}
          </div>

          <button
            type="button"
            disabled={lockoutSeconds > 0 || isChecking}
            onClick={() => handleDigitPress('0')}
            className="w-[72px] h-[72px] mx-auto rounded-full bg-white border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.03)] text-2xl font-semibold text-[#1d1d1f] tabular-nums flex items-center justify-center hover:bg-[#fafafa] active:scale-90 active:bg-[#1d1d1f] active:text-white transition-all disabled:opacity-40"
          >
            0
          </button>

          <button
            type="button"
            disabled={digits.length === 0 || lockoutSeconds > 0 || isChecking}
            onClick={handleBackspace}
            aria-label="Xoá một số"
            className="w-[72px] h-[72px] mx-auto rounded-full flex items-center justify-center text-[#1d1d1f] hover:bg-black/[0.05] active:scale-90 transition-all disabled:opacity-25"
          >
            <span className="material-symbols-rounded text-2xl">backspace</span>
          </button>
        </div>
      </div>
    </div>
  );
};
