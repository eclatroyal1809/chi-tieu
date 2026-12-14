import React, { useState, useRef, useEffect, useCallback } from 'react';
import jsQR from 'jsqr';
import { parseVietQR, VIETNAM_BANKS, getVietQRDeepLink, getDirectAppScheme, getDirectQRScannerScheme, getDynamicVietQRImage, ParsedVietQR } from '../utils/vietqr';
import { Account, AccountType, SplitType } from '../types';
import { SPLIT_OPTIONS } from '../constants';

interface QRScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts?: Account[];
  onLogTransaction?: (data: {
    amount: number;
    description: string;
    account: AccountType;
    splitType: SplitType;
    date: Date;
  }) => void;
  getAmountSuggestions: (val: string) => number[];
  formatCurrency: (amount: number) => string;
}

export const QRScannerModal: React.FC<QRScannerModalProps> = ({
  isOpen,
  onClose,
  onLogTransaction,
  getAmountSuggestions,
  formatCurrency
}) => {
  // Mode: 'scan' | 'confirm' | 'success'
  const [step, setStep] = useState<'scan' | 'confirm' | 'success'>('scan');

  // Scanner States
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchOn, setTorchOn] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);

  // Transfer Form States
  const [parsedData, setParsedData] = useState<ParsedVietQR | null>(null);
  const [selectedBankCode, setSelectedBankCode] = useState<string>('tcb');
  const [accountNumber, setAccountNumber] = useState<string>('');
  const [beneficiaryName, setBeneficiaryName] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [note, setNote] = useState<string>('Chuyen tien');
  const [selectedPayerBank, setSelectedPayerBank] = useState<'tcb' | 'mb'>('tcb');
  const [autoLogToLedger, setAutoLogToLedger] = useState<boolean>(true);
  const [selectedSplitType, setSelectedSplitType] = useState<SplitType>(SplitType.ME_ONLY);
  const [qrImageUrl, setQrImageUrl] = useState<string>('');
  const [copiedField, setCopiedField] = useState<'account' | 'amount' | 'all' | null>(null);
  const [isSavingQR, setIsSavingQR] = useState<boolean>(false);
  const [saveQRSuccess, setSaveQRSuccess] = useState<boolean>(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Video & Canvas Refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number | null>(null);

  // Stop camera stream cleanly
  const stopCamera = useCallback(() => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
  }, []);

  // Format number input with thousands separators
  const formatNumberInput = (val: string) => {
    const raw = val.replace(/\D/g, '');
    if (!raw) return '';
    return new Intl.NumberFormat('vi-VN').format(parseInt(raw, 10));
  };

  const parseSmartAmount = (val: string): number => {
    const raw = val.replace(/\D/g, '');
    if (!raw) return 0;
    return parseInt(raw, 10);
  };

  // Start Camera
  const startCamera = useCallback(async () => {
    stopCamera();
    setCameraError(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Trình duyệt không hỗ trợ truy cập máy ảnh. Bạn có thể tải ảnh mã QR lên.');
      return;
    }

    try {
      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      // Check flashlight support
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        const capabilities = (videoTrack.getCapabilities?.() as { torch?: boolean }) || {};
        setHasTorch(!!capabilities.torch);
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.setAttribute('playsinline', 'true');
        await videoRef.current.play();
        scanFrameLoop();
      }
    } catch (err: unknown) {
      console.warn('Camera error:', err);
      setCameraError('Không thể mở camera. Vui lòng cấp quyền hoặc tải ảnh mã QR từ máy.');
    }
  }, [facingMode, stopCamera]);

  // Frame scanning loop using jsqr
  const scanFrameLoop = () => {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    if (video.readyState === video.HAVE_ENOUGH_DATA && ctx) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'dontInvert'
      });

      if (code && code.data) {
        // Haptic feedback
        try {
          if (navigator.vibrate) navigator.vibrate(50);
        } catch {
          // ignore
        }
        handleScannedCode(code.data);
        return;
      }
    }

    animFrameRef.current = requestAnimationFrame(scanFrameLoop);
  };

  // Handle scanned QR payload
  const handleScannedCode = (rawPayload: string) => {
    stopCamera();
    const parsed = parseVietQR(rawPayload);
    setParsedData(parsed);
    setSelectedBankCode(parsed.bankCode);
    setAccountNumber(parsed.accountNumber);
    setBeneficiaryName(parsed.beneficiaryName || '');
    if (parsed.amount && parsed.amount > 0) {
      setAmountInput(formatNumberInput(parsed.amount.toString()));
    }
    if (parsed.purpose) {
      setNote(parsed.purpose);
    }
    setStep('confirm');
  };

  // File Upload Decoder
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code && code.data) {
          setModalError(null);
          handleScannedCode(code.data);
        } else {
          setModalError('Không tìm thấy mã QR hợp lệ trong ảnh đã chọn. Vui lòng thử lại với ảnh rõ hơn.');
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Toggle Torch
  const toggleTorch = async () => {
    if (!streamRef.current) return;
    const track = streamRef.current.getVideoTracks()[0];
    if (!track) return;
    try {
      const nextTorch = !torchOn;
      await (track.applyConstraints as (c: unknown) => Promise<void>)({
        advanced: [{ torch: nextTorch }]
      });
      setTorchOn(nextTorch);
    } catch (e) {
      console.warn('Torch not supported', e);
    }
  };

  // Copy to clipboard helper with visual tick feedback
  const handleCopyText = async (text: string, field: 'account' | 'amount' | 'all') => {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setCopiedField(field);
        setTimeout(() => setCopiedField(null), 3000);
      }
    } catch (e) {
      console.warn('Clipboard copy error:', e);
    }
  };

  // Download QR image helper with mobile Web Share support
  const downloadQR = async (imgUrl: string): Promise<'shared' | 'downloaded' | 'cancelled' | 'error'> => {
    setIsSavingQR(true);
    const amountNum = parseSmartAmount(amountInput);
    const fileName = `VietQR_${selectedBankCode.toUpperCase()}_${accountNumber}_${amountNum}.png`;

    try {
      const response = await fetch(imgUrl, { mode: 'cors' });
      const blob = await response.blob();

      // Mobile Safari / Chrome Web Share API (Saves directly to Camera Roll/Photos)
      const file = new File([blob], fileName, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: `VietQR ${formatCurrency(amountNum)}`,
            text: `Mã VietQR chuyển ${formatCurrency(amountNum)} đến ${accountNumber}`
          });
          setSaveQRSuccess(true);
          setTimeout(() => setSaveQRSuccess(false), 4000);
          return 'shared';
        } catch (shareErr: any) {
          if (shareErr?.name === 'AbortError') {
            return 'cancelled';
          }
          // Fall through to standard download if share failed for another reason
        }
      }

      // Standard browser download
      const blobUrl = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => window.URL.revokeObjectURL(blobUrl), 2000);
      setSaveQRSuccess(true);
      setTimeout(() => setSaveQRSuccess(false), 4000);
      return 'downloaded';
    } catch {
      setModalError('Không thể tự tải ảnh QR. Bạn có thể nhấn giữ trực tiếp lên mã QR để lưu ảnh.');
      return 'error';
    } finally {
      setIsSavingQR(false);
    }
  };

  // Open direct bank app / scanner
  const openBankApp = (targetPayer: 'tcb' | 'mb', mode: 'deeplink' | 'scanner' | 'app') => {
    const amountNum = parseSmartAmount(amountInput);
    let url = '';

    if (mode === 'scanner') {
      url = getDirectQRScannerScheme(targetPayer);
    } else if (mode === 'app') {
      url = getDirectAppScheme(targetPayer);
    } else {
      url = getVietQRDeepLink({
        appCode: targetPayer,
        bankCodeOrBin: selectedBankCode,
        accountNumber,
        amount: amountNum,
        note
      });
    }

    try {
      window.location.href = url;
    } catch {
      setModalError('Không thể mở tự động ứng dụng ngân hàng trên thiết bị này. Vui lòng mở app ngân hàng và quét mã QR đã lưu.');
    }
  };

  // Execute Transfer to Bank App (await QR save/share before launching bank app so iOS Share Sheet isn't cut short)
  const handleExecuteTransfer = async (
    targetPayer: 'tcb' | 'mb', 
    saveQRFirst: boolean = true,
    launchMode: 'deeplink' | 'scanner' | 'app' = 'deeplink'
  ) => {
    const amountNum = parseSmartAmount(amountInput);
    if (!accountNumber) {
      setModalError('Vui lòng nhập hoặc kiểm tra số tài khoản nhận tiền.');
      return;
    }
    if (amountNum <= 0) {
      setModalError('Vui lòng nhập số tiền cần chuyển.');
      return;
    }
    setModalError(null);

    setSelectedPayerBank(targetPayer);

    // Generate dynamic QR image with exact amount & description
    const dynamicQr = getDynamicVietQRImage({
      bankCodeOrBin: selectedBankCode,
      accountNumber,
      amount: amountNum,
      note
    });
    setQrImageUrl(dynamicQr);

    // Auto copy account number to clipboard so banking app can detect it
    handleCopyText(accountNumber, 'account');

    // If auto log is checked, record transaction in ledger with full splitType and date
    if (autoLogToLedger && onLogTransaction) {
      const accountType = targetPayer === 'tcb' ? AccountType.TCB : AccountType.MB;
      const bankInfo = VIETNAM_BANKS.find(b => b.code === selectedBankCode);
      const desc = `CK ${bankInfo?.shortName || selectedBankCode} - ${beneficiaryName || accountNumber}: ${note}`;
      onLogTransaction({
        amount: amountNum,
        description: desc,
        account: accountType,
        splitType: selectedSplitType,
        date: new Date()
      });
    }

    // Move to step 3 immediately so manual launch & copy buttons are ready behind/after Share Sheet
    setStep('success');

    // Wait for QR save/Share Sheet to finish before launching the banking app
    if (saveQRFirst) {
      const saveResult = await downloadQR(dynamicQr);
      if (saveResult === 'error') {
        // Stay on step 3 so user can save manually or launch bank app without losing context
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 180));
    }

    openBankApp(targetPayer, launchMode);
  };

  // Reset or initialize on open
  useEffect(() => {
    if (isOpen) {
      setStep('scan');
      setCameraError(null);
      setModalError(null);
      setParsedData(null);
      setAccountNumber('');
      setBeneficiaryName('');
      setAmountInput('');
      setNote('Chuyen tien');
      setSelectedSplitType(SplitType.ME_ONLY);
      startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [isOpen, startCamera, stopCamera]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      {/* Backdrop */}
      <div 
        className="absolute inset-0 bg-black/60 backdrop-blur-md transition-opacity" 
        onClick={onClose}
      />

      {/* Main Apple Modal Sheet */}
      <div className="bg-white w-full max-w-md rounded-t-[36px] sm:rounded-[36px] overflow-hidden shadow-2xl relative z-10 max-h-[92vh] flex flex-col border border-black/[0.06] animate-slide-up">
        
        {/* Apple Sheet Pull Bar */}
        <div className="w-10 h-1.5 bg-black/15 rounded-full mx-auto my-3 shrink-0 sm:hidden"></div>

        {/* Modal Header */}
        <div className="px-6 py-3 flex items-center justify-between border-b border-black/[0.04] shrink-0">
          <div className="flex items-center gap-2">
            <span className="material-symbols-rounded text-xl text-[#0071e3]">qr_code_scanner</span>
            <h3 className="font-semibold text-base text-[#1d1d1f]">
              {step === 'scan' ? 'Quét mã QR VietQR' : step === 'confirm' ? 'Chuyển tiền qua Ngân hàng' : 'Đang mở ứng dụng...'}
            </h3>
          </div>
          <button 
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#f5f5f7] hover:bg-black/5 flex items-center justify-center text-[#6e6e73] transition-colors"
          >
            <span className="material-symbols-rounded text-base">close</span>
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {modalError && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-[#ff3b30]/10 border border-[#ff3b30]/20 text-xs font-medium text-[#ff3b30] flex items-center justify-between gap-2">
              <span>{modalError}</span>
              <button type="button" onClick={() => setModalError(null)} className="shrink-0 hover:opacity-75">
                <span className="material-symbols-rounded text-base">close</span>
              </button>
            </div>
          )}
          
          {/* STEP 1: SCAN QR CAMERA VIEW */}
          {step === 'scan' && (
            <div className="space-y-4">
              <p className="text-xs text-[#6e6e73] text-center">
                Hướng camera về phía mã QR hoặc tải ảnh mã QR từ thư viện ảnh
              </p>

              {/* Viewfinder Frame */}
              <div className="relative w-full aspect-square max-w-[320px] mx-auto rounded-3xl overflow-hidden bg-black flex items-center justify-center shadow-inner">
                {cameraError ? (
                  <div className="p-6 text-center text-white/70 space-y-3">
                    <span className="material-symbols-rounded text-4xl text-[#ff3b30]">no_photography</span>
                    <p className="text-xs leading-relaxed">{cameraError}</p>
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="px-4 py-2 bg-white/20 hover:bg-white/30 text-white text-xs font-semibold rounded-full transition-all"
                    >
                      Chọn ảnh mã QR
                    </button>
                  </div>
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    <canvas ref={canvasRef} className="hidden" />

                    {/* Scanner Overlay UI */}
                    <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                      {/* Targeting Box */}
                      <div className="w-56 h-56 border-2 border-white/60 rounded-3xl relative shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
                        {/* Animated Laser line */}
                        <div className="absolute left-2 right-2 h-0.5 bg-gradient-to-r from-transparent via-[#0071e3] to-transparent animate-pulse top-1/2 -translate-y-1/2"></div>
                        
                        {/* Corner markers */}
                        <div className="absolute top-2 left-2 w-4 h-4 border-t-2 border-l-2 border-[#0071e3] rounded-tl-lg"></div>
                        <div className="absolute top-2 right-2 w-4 h-4 border-t-2 border-r-2 border-[#0071e3] rounded-tr-lg"></div>
                        <div className="absolute bottom-2 left-2 w-4 h-4 border-b-2 border-l-2 border-[#0071e3] rounded-bl-lg"></div>
                        <div className="absolute bottom-2 right-2 w-4 h-4 border-b-2 border-r-2 border-[#0071e3] rounded-br-lg"></div>
                      </div>
                    </div>

                    {/* Camera Control Buttons */}
                    <div className="absolute bottom-3 inset-x-0 flex justify-center items-center gap-3 z-20">
                      {hasTorch && (
                        <button
                          onClick={toggleTorch}
                          className={`w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-md transition-all ${
                            torchOn ? 'bg-yellow-400 text-black' : 'bg-black/40 text-white hover:bg-black/60'
                          }`}
                          title="Bật/tắt đèn flash"
                        >
                          <span className="material-symbols-rounded text-lg">{torchOn ? 'flash_on' : 'flash_off'}</span>
                        </button>
                      )}
                      <button
                        onClick={() => setFacingMode(prev => prev === 'environment' ? 'user' : 'environment')}
                        className="w-10 h-10 rounded-full bg-black/40 text-white hover:bg-black/60 backdrop-blur-md flex items-center justify-center transition-all"
                        title="Đổi camera trước/sau"
                      >
                        <span className="material-symbols-rounded text-lg">flip_camera_ios</span>
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Action Buttons: Pick Image or Input Manually */}
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="py-3 px-4 bg-[#f5f5f7] hover:bg-[#e8e8ed] active:scale-[0.98] text-[#1d1d1f] font-medium rounded-2xl text-xs flex items-center justify-center gap-2 transition-all border border-black/[0.04]"
                >
                  <span className="material-symbols-rounded text-base">photo_library</span>
                  Chọn từ thư viện ảnh
                </button>

                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setStep('confirm');
                  }}
                  className="py-3 px-4 bg-[#f5f5f7] hover:bg-[#e8e8ed] active:scale-[0.98] text-[#1d1d1f] font-medium rounded-2xl text-xs flex items-center justify-center gap-2 transition-all border border-black/[0.04]"
                >
                  <span className="material-symbols-rounded text-base">keyboard</span>
                  Nhập thông tin tay
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: FILL AMOUNT & SELECT TECHCOMBANK OR MB BANK */}
          {step === 'confirm' && (
            <div className="space-y-4">
              {/* Recipient Details Card */}
              <div className="bg-[#f5f5f7] p-4 rounded-2xl border border-black/[0.04] space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider">Tài khoản nhận</span>
                  <span className="text-[11px] font-semibold text-[#0071e3] bg-[#0071e3]/10 px-2 py-0.5 rounded-full">
                    VietQR 24/7
                  </span>
                </div>

                {/* Bank Selector */}
                <div>
                  <label className="text-[11px] text-[#6e6e73] font-medium block mb-1">Ngân hàng thụ hưởng</label>
                  <select
                    value={selectedBankCode}
                    onChange={(e) => setSelectedBankCode(e.target.value)}
                    className="w-full bg-white border border-black/[0.06] rounded-xl px-3 py-2 text-base font-semibold text-[#1d1d1f] outline-none"
                  >
                    {VIETNAM_BANKS.map((b) => (
                      <option key={b.code} value={b.code}>
                        {b.shortName} - {b.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Account Number */}
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <label className="text-[11px] text-[#6e6e73] font-medium block mb-0.5">Số tài khoản</label>
                    <input
                      type="text"
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value.replace(/\s+/g, ''))}
                      placeholder="Nhập số tài khoản thụ hưởng"
                      className="w-full bg-white border border-black/[0.06] rounded-xl px-3 py-2 text-base font-semibold text-[#1d1d1f] outline-none font-mono tracking-wider placeholder:text-xs placeholder:font-sans"
                    />
                  </div>
                  {accountNumber && (
                    <button
                      type="button"
                      onClick={() => handleCopyText(accountNumber, 'account')}
                      className="mt-4 px-3 py-2 bg-white border border-black/[0.06] rounded-xl text-xs font-medium text-[#1d1d1f] hover:bg-black/5 active:scale-95 transition-all flex items-center gap-1"
                    >
                      <span className="material-symbols-rounded text-sm">
                        {copiedField === 'account' ? 'check' : 'content_copy'}
                      </span>
                      <span>{copiedField === 'account' ? 'Đã chép' : 'Chép'}</span>
                    </button>
                  )}
                </div>

                {/* Beneficiary Name if present */}
                {beneficiaryName && (
                  <div>
                    <label className="text-[11px] text-[#6e6e73] font-medium block mb-0.5">Người thụ hưởng</label>
                    <p className="text-xs font-semibold uppercase text-[#1d1d1f] bg-white px-3 py-2 rounded-xl border border-black/[0.06]">
                      {beneficiaryName}
                    </p>
                  </div>
                )}
              </div>

              {/* Amount Input with Smart Suggestions */}
              <div className="bg-white p-4 rounded-2xl border border-black/[0.06] shadow-sm">
                <label className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider block text-center mb-1">
                  Số tiền chuyển khoản
                </label>
                
                <div className="text-center mb-2">
                  <div className="inline-flex items-baseline justify-center">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={amountInput}
                      onChange={(e) => setAmountInput(formatNumberInput(e.target.value))}
                      placeholder="0"
                      className="text-3xl sm:text-4xl font-semibold tracking-tight text-center outline-none bg-transparent placeholder-black/15 text-[#1d1d1f] max-w-[240px]"
                    />
                    <span className="text-sm font-semibold text-[#6e6e73] ml-1">₫</span>
                  </div>
                  {amountInput && (
                    <p className="text-xs font-medium text-[#6e6e73] mt-0.5">
                      {formatCurrency(parseSmartAmount(amountInput))}
                    </p>
                  )}
                </div>

                {/* Smart Amount Suggestions */}
                <div className="pt-1">
                  <p className="text-[11px] text-center font-semibold text-[#6e6e73] uppercase tracking-wider mb-1.5">
                    Gợi ý số tiền nhanh
                  </p>
                  <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar py-1 px-1 flex-wrap">
                    {getAmountSuggestions(amountInput).map((sugg) => (
                      <button
                        key={sugg}
                        type="button"
                        onClick={() => setAmountInput(formatNumberInput(sugg.toString()))}
                        className={`px-3 py-1 rounded-full text-xs font-semibold transition-all active:scale-95 border ${
                          parseSmartAmount(amountInput) === sugg
                            ? 'bg-[#1d1d1f] text-white border-[#1d1d1f] shadow-sm'
                            : 'bg-[#f5f5f7] hover:bg-[#e8e8ed] text-[#1d1d1f] border-black/[0.04]'
                        }`}
                      >
                        {formatCurrency(sugg)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Transfer Note / Message */}
              <div>
                <label className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider block mb-1 px-1">
                  Nội dung chuyển tiền
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Lời nhắn chuyển tiền"
                  className="w-full bg-[#f5f5f7] border border-black/[0.06] rounded-2xl px-4 py-3 text-base font-medium text-[#1d1d1f] placeholder:text-sm outline-none"
                />
              </div>

              {/* Auto Log Checkbox & Quick Split Selector */}
              <div className="bg-[#f5f5f7] p-3.5 rounded-2xl border border-black/[0.04] space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer select-none min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={autoLogToLedger}
                    onChange={(e) => setAutoLogToLedger(e.target.checked)}
                    className="w-4 h-4 rounded text-[#0071e3] accent-[#1d1d1f] focus:ring-0 cursor-pointer"
                  />
                  <span className="text-xs text-[#1d1d1f] font-semibold">
                    Tự động ghi nhận vào sổ chi tiêu của ví tương ứng
                  </span>
                </label>

                {autoLogToLedger && (
                  <div className="pt-1 border-t border-black/[0.05]">
                    <p className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-2">
                      Phân bổ chi phí
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {SPLIT_OPTIONS.map((opt) => {
                        const isSelected = selectedSplitType === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setSelectedSplitType(opt.id as SplitType)}
                            className={`min-h-[40px] px-2.5 py-2 rounded-xl text-xs font-medium border text-left flex items-center gap-2 transition-all active:scale-[0.98] ${
                              isSelected
                                ? 'bg-[#0071e3]/10 border-[#0071e3] text-[#0071e3] font-semibold'
                                : 'bg-white border-black/[0.05] text-[#1d1d1f] hover:border-black/15'
                            }`}
                          >
                            <span className="material-symbols-rounded text-sm shrink-0">{opt.icon}</span>
                            <span className="truncate">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Primary Bank Buttons: Techcombank & MB Bank */}
              <div className="pt-2 space-y-3">
                <p className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider text-center">
                  Chọn ứng dụng ngân hàng để chuyển
                </p>

                {/* Techcombank Action Group */}
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => handleExecuteTransfer('tcb', true)}
                    disabled={!accountNumber || parseSmartAmount(amountInput) <= 0}
                    className="w-full py-3.5 px-4 bg-gradient-to-r from-[#e3001b] to-[#b30015] hover:opacity-95 active:scale-[0.98] text-white rounded-2xl font-medium text-xs shadow-sm flex items-center justify-between transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-[#e3001b] font-black text-xs shadow-sm">
                        TCB
                      </div>
                      <div className="text-left">
                        <p className="font-semibold text-sm">Chuyển qua Techcombank</p>
                        <p className="text-[11px] text-white/80">Lưu mã QR chứa {formatCurrency(parseSmartAmount(amountInput))} + Mở app</p>
                      </div>
                    </div>
                    <span className="material-symbols-rounded text-lg">arrow_forward</span>
                  </button>
                  <p className="text-[11px] text-[#6e6e73] text-center px-1">
                    ⚡ Tự động tải mã QR để vào app quét ảnh điền đúng 100% số tiền
                  </p>
                </div>

                {/* MB Bank Action Group */}
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => handleExecuteTransfer('mb', true)}
                    disabled={!accountNumber || parseSmartAmount(amountInput) <= 0}
                    className="w-full py-3.5 px-4 bg-gradient-to-r from-[#003399] to-[#002266] hover:opacity-95 active:scale-[0.98] text-white rounded-2xl font-medium text-xs shadow-sm flex items-center justify-between transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center text-[#003399] font-black text-xs shadow-sm">
                        MB
                      </div>
                      <div className="text-left">
                        <p className="font-semibold text-sm">Chuyển qua MB Bank</p>
                        <p className="text-[11px] text-white/80">Lưu mã QR chứa {formatCurrency(parseSmartAmount(amountInput))} + Mở app</p>
                      </div>
                    </div>
                    <span className="material-symbols-rounded text-lg">arrow_forward</span>
                  </button>
                  <p className="text-[11px] text-[#6e6e73] text-center px-1">
                    ⚡ Tự động tải mã QR để vào app quét ảnh điền đúng 100% số tiền
                  </p>
                </div>

                {/* Scan Again Link */}
                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStep('scan');
                      startCamera();
                    }}
                    className="text-xs font-semibold text-[#0071e3] hover:underline"
                  >
                    ← Quét mã QR khác
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 3: SUCCESS / WHY HOMEPAGE & HOW TO AUTO-FILL MONEY 100% */}
          {step === 'success' && (
            <div className="py-2 text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-[#0071e3]/10 text-[#0071e3] flex items-center justify-center mx-auto">
                <span className="material-symbols-rounded text-2xl">sync_alt</span>
              </div>

              <div>
                <h4 className="text-base font-semibold text-[#1d1d1f]">
                  {isSavingQR
                    ? 'Đang lưu ảnh QR vào máy...'
                    : `Sẵn sàng mở ${selectedPayerBank === 'tcb' ? 'Techcombank' : 'MB Bank'}`}
                </h4>
                <p className="text-xs text-[#6e6e73] mt-1 max-w-xs mx-auto">
                  Số tiền cần chuyển: <strong className="text-[#1d1d1f] text-sm">{formatCurrency(parseSmartAmount(amountInput))}</strong>
                  <br />
                  STK nhận: <strong className="text-[#1d1d1f] font-mono">{accountNumber}</strong>
                </p>
              </div>

              {/* Security Policy Clarification Box */}
              <div className="bg-[#fff9e6] border border-[#ffe58f] p-3.5 rounded-2xl text-left space-y-1.5 shadow-sm">
                <div className="flex items-center gap-2 text-[#d48806] font-semibold text-xs">
                  <span className="material-symbols-rounded text-base">security</span>
                  <span>Vì sao ngân hàng mở ra ở Trang chủ?</span>
                </div>
                <p className="text-[11px] text-[#874d00] leading-relaxed">
                  Vì lý do bảo mật sinh trắc học bắt buộc, các app ngân hàng <strong>không cho phép trang web tự ý can thiệp điền số tiền trực tiếp</strong> từ link bên ngoài để chống gian lận. Bạn làm theo 3 bước cực nhanh dưới đây:
                </p>
              </div>

              {/* 3-Step 100% Autofill Guide */}
              <div className="bg-[#f5f5f7] p-4 rounded-3xl border border-black/[0.05] text-left space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-[#1d1d1f] font-semibold text-xs">
                    <span className="material-symbols-rounded text-base text-[#0071e3]">auto_fix_high</span>
                    <span>Tự động điền 100% số tiền qua Quét ảnh:</span>
                  </div>
                  {saveQRSuccess && (
                    <span className="text-[11px] text-[#34c759] font-bold bg-[#34c759]/15 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                      <span className="material-symbols-rounded text-xs">check</span>
                      Đã lưu ảnh QR
                    </span>
                  )}
                </div>
                
                <div className="space-y-2 text-[11px] text-[#48484a] leading-relaxed">
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#1d1d1f] text-white flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5">1</span>
                    <span>Bấm nút <strong>"Lưu ảnh QR vào máy"</strong> bên dưới (ảnh chứa sẵn số tiền {formatCurrency(parseSmartAmount(amountInput))}).</span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#1d1d1f] text-white flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5">2</span>
                    <span>Mở app {selectedPayerBank === 'tcb' ? 'Techcombank' : 'MB Bank'}, bấm biểu tượng <strong>Quét mã QR</strong> ở góc trên màn hình.</span>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-[#1d1d1f] text-white flex items-center justify-center text-[11px] font-bold shrink-0 mt-0.5">3</span>
                    <span>Bấm <strong>"Chọn ảnh từ thư viện"</strong> (chọn ảnh QR vừa lưu ở đầu album). 👉 <strong>App sẽ tự động mở màn hình chuyển tiền và điền đúng {formatCurrency(parseSmartAmount(amountInput))} 100%!</strong></span>
                  </div>
                </div>

                {/* Direct Action Buttons for Saving QR */}
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => qrImageUrl && downloadQR(qrImageUrl)}
                    disabled={isSavingQR}
                    className="w-full py-2.5 px-3 bg-white text-[#1d1d1f] border border-black/[0.08] hover:bg-black/5 active:scale-95 font-semibold rounded-xl text-xs flex items-center justify-center gap-2 shadow-sm transition-all"
                  >
                    <span className="material-symbols-rounded text-base text-[#0071e3]">
                      {saveQRSuccess ? 'check_circle' : 'download'}
                    </span>
                    <span>
                      {isSavingQR ? 'Đang lưu ảnh QR...' : saveQRSuccess ? 'Đã lưu ảnh QR vào thư viện máy ✓' : 'Lưu ảnh QR có sẵn số tiền vào máy'}
                    </span>
                  </button>
                </div>
              </div>

              {/* 1-Tap Copy Shortcuts (Phương án 2: Chép dán nhanh) */}
              <div className="bg-white p-3.5 rounded-2xl border border-black/[0.06] text-left space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6e6e73]">
                  Sao chép nhanh nếu bạn tự nhập trong app
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyText(parseSmartAmount(amountInput).toString(), 'amount')}
                    className="py-2 px-3 bg-[#f5f5f7] hover:bg-[#e8e8ed] active:scale-95 rounded-xl text-left border border-black/[0.04] transition-all flex items-center justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] text-[#6e6e73] uppercase font-semibold">Số tiền</p>
                      <p className="text-xs font-semibold text-[#1d1d1f] truncate">{formatCurrency(parseSmartAmount(amountInput))}</p>
                    </div>
                    <span className="material-symbols-rounded text-sm text-[#0071e3] shrink-0">
                      {copiedField === 'amount' ? 'check' : 'content_copy'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopyText(accountNumber, 'account')}
                    className="py-2 px-3 bg-[#f5f5f7] hover:bg-[#e8e8ed] active:scale-95 rounded-xl text-left border border-black/[0.04] transition-all flex items-center justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] text-[#6e6e73] uppercase font-semibold">Số tài khoản</p>
                      <p className="text-xs font-semibold text-[#1d1d1f] truncate font-mono">{accountNumber}</p>
                    </div>
                    <span className="material-symbols-rounded text-sm text-[#0071e3] shrink-0">
                      {copiedField === 'account' ? 'check' : 'content_copy'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Dynamic QR Preview */}
              {qrImageUrl && (
                <div className="bg-[#f5f5f7] p-3 rounded-2xl border border-black/[0.05] inline-block max-w-[240px] mx-auto space-y-1">
                  <img
                    src={qrImageUrl}
                    alt="VietQR Dynamic"
                    className="w-44 h-44 mx-auto rounded-xl bg-white p-2 shadow-sm border border-black/[0.06]"
                  />
                  <p className="text-[11px] text-[#6e6e73]">Mã VietQR chứa {formatCurrency(parseSmartAmount(amountInput))}</p>
                </div>
              )}

              {/* Primary App Launch Action Buttons */}
              <div className="space-y-2 pt-1">
                {/* Direct QR Scanner Scheme */}
                <button
                  type="button"
                  onClick={() => openBankApp(selectedPayerBank, 'scanner')}
                  className={`w-full py-3.5 text-white font-semibold rounded-2xl text-xs shadow-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all ${
                    selectedPayerBank === 'tcb' 
                      ? 'bg-gradient-to-r from-[#e3001b] to-[#b30015]' 
                      : 'bg-gradient-to-r from-[#003399] to-[#002266]'
                  }`}
                >
                  <span className="material-symbols-rounded text-base">qr_code_scanner</span>
                  <span>Mở thẳng Quét QR của {selectedPayerBank === 'tcb' ? 'Techcombank' : 'MB Bank'}</span>
                </button>

                {/* Open Normal App Scheme */}
                <button
                  type="button"
                  onClick={() => openBankApp(selectedPayerBank, 'app')}
                  className="w-full py-2.5 bg-white border border-black/[0.08] hover:bg-black/5 text-[#1d1d1f] font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all active:scale-[0.98]"
                >
                  <span className="material-symbols-rounded text-base text-[#6e6e73]">open_in_new</span>
                  <span>Mở ứng dụng {selectedPayerBank === 'tcb' ? 'Techcombank' : 'MB Bank'}</span>
                </button>

                {/* Finished Button */}
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-3 bg-[#f5f5f7] hover:bg-[#e8e8ed] text-[#1d1d1f] font-medium rounded-2xl text-xs transition-all"
                >
                  Đã chuyển xong & Đóng lại
                </button>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};
