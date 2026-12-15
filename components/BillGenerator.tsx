import React, { useMemo, useState } from 'react';
import { Transaction, SplitType, TransactionType, AccountType } from '../types';
import { MEO_NAME } from '../constants';
import { getWalletVisualTheme } from './AccountCard';
// @ts-ignore
import html2canvas from 'html2canvas';

interface BillGeneratorProps {
  transactions: Transaction[];
  onClose: () => void;
  onSettle: (txIds: string[], finalPayment: number, surplus: number, targetAccount: AccountType) => void;
  isHistorical?: boolean;
  historicalDate?: string;
  historicalTotalPaid?: number;
}

export const BillGenerator: React.FC<BillGeneratorProps> = ({
  transactions,
  onClose,
  onSettle,
  isHistorical = false,
  historicalDate,
  historicalTotalPaid = 0,
}) => {
  const [isCapturing, setIsCapturing] = useState(false);
  const [step, setStep] = useState<'preview' | 'confirm'>('preview');
  const [payAmount, setPayAmount] = useState('');
  const [selectedTargetAccount, setSelectedTargetAccount] = useState<AccountType>(AccountType.MB);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [cachedBlob, setCachedBlob] = useState<Blob | null>(null);
  const [cachedFileName, setCachedFileName] = useState<string>('');
  const [shareSuccess, setShareSuccess] = useState<boolean>(false);
  const [captureError, setCaptureError] = useState<string | null>(null);

  const BASE_FEE = 0;

  const activeTransactions = useMemo(() => {
    const filtered = isHistorical
      ? transactions.filter(
          (t) =>
            t.splitType === SplitType.MEO_ONLY ||
            t.splitType === SplitType.SHARED ||
            t.splitType === SplitType.MEO_PAID
        )
      : transactions.filter(
          (t) =>
            !t.isSettled &&
            t.type !== TransactionType.TRANSFER &&
            t.type !== TransactionType.SETTLEMENT &&
            (t.splitType === SplitType.MEO_ONLY ||
              t.splitType === SplitType.SHARED ||
              t.splitType === SplitType.MEO_PAID)
        );
    return [...filtered].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [transactions, isHistorical]);

  const { sharedItems, meoOnlyItems, meoPaidItems, sharedMeoTotal, meoOnlyTotal, meoPaidTotal, grossMeoCharge, totalDebt } =
    useMemo(() => {
      const shared = activeTransactions.filter((t) => t.splitType === SplitType.SHARED);
      const meoOnly = activeTransactions.filter((t) => t.splitType === SplitType.MEO_ONLY);
      const meoPaid = activeTransactions.filter((t) => t.splitType === SplitType.MEO_PAID);

      const sTotal = shared.reduce((sum, t) => sum + t.amount / 2, 0);
      const oTotal = meoOnly.reduce((sum, t) => sum + t.amount, 0);
      const pTotal = meoPaid.reduce((sum, t) => sum + t.amount, 0);

      const gross = sTotal + oTotal;
      const netDebt = gross - pTotal - BASE_FEE;

      return {
        sharedItems: shared,
        meoOnlyItems: meoOnly,
        meoPaidItems: meoPaid,
        sharedMeoTotal: sTotal,
        meoOnlyTotal: oTotal,
        meoPaidTotal: pTotal,
        grossMeoCharge: gross,
        totalDebt: netDebt,
      };
    }, [activeTransactions]);

  const isCredit = totalDebt < 0;
  const showBaseFee = BASE_FEE > 0;

  const formatNumberInput = (value: string) => {
    const raw = value.replace(/\D/g, '');
    if (!raw) return '';
    return new Intl.NumberFormat('vi-VN').format(parseInt(raw, 10));
  };

  const parseNumber = (val: string) => parseInt(val.replace(/\./g, ''), 10) || 0;

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);

  const formatDate = (isoString: string) =>
    new Date(isoString).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });

  const formatReceiptTimestamp = (isoString?: string) =>
    new Date(isoString || new Date().toISOString()).toLocaleDateString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

  const handleDownloadImage = async () => {
    setCaptureError(null);
    setIsCapturing(true);
    const element = document.getElementById('bill-receipt-node');
    const scrollContainer = element?.parentElement;

    if (!element || !scrollContainer) {
      setIsCapturing(false);
      return;
    }

    const originalOverflow = scrollContainer.style.overflow;
    const originalHeight = scrollContainer.style.height;
    const originalMaxHeight = scrollContainer.style.maxHeight;
    const parentFlex = scrollContainer.style.flex;

    scrollContainer.style.overflow = 'visible';
    scrollContainer.style.height = 'auto';
    scrollContainer.style.maxHeight = 'none';
    scrollContainer.style.flex = 'none';

    const modalContainer = scrollContainer.parentElement;
    let originalModalMaxHeight = '';
    if (modalContainer) {
      originalModalMaxHeight = modalContainer.style.maxHeight;
      modalContainer.style.maxHeight = 'none';
    }

    try {
      await new Promise((resolve) => setTimeout(resolve, 150));

      const canvas = await html2canvas(element, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        allowTaint: true,
        logging: false,
      });

      const dateStr = historicalDate || new Date().toISOString();
      const fileName = `Hoa-don-${MEO_NAME}-${new Date(dateStr)
        .toLocaleDateString('vi-VN')
        .replace(/\//g, '-')}.png`;
      const dataUrl = canvas.toDataURL('image/png');
      setPreviewImageUrl(dataUrl);
      setCachedFileName(fileName);

      const blob: Blob | null = await new Promise((resolve) => {
        canvas.toBlob((b: Blob | null) => resolve(b), 'image/png', 0.95);
      });

      if (blob) {
        setCachedBlob(blob);
        const file = new File([blob], fileName, { type: 'image/png' });

        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({
              files: [file],
              title: `Hoá đơn đối soát - ${MEO_NAME}`,
              text: `Hoá đơn đối soát cùng ${MEO_NAME}`,
            });
            setShareSuccess(true);
            setTimeout(() => setShareSuccess(false), 3000);
            return;
          } catch (shareErr: any) {
            console.log('Share dismissed or cancelled:', shareErr);
            return;
          }
        }

        try {
          const blobUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.download = fileName;
          link.href = blobUrl;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
          setShareSuccess(true);
          setTimeout(() => setShareSuccess(false), 3000);
        } catch (dlErr) {
          console.warn('Direct download link failed, relying on preview modal:', dlErr);
        }
      }
    } catch (err) {
      console.error('Export failed', err);
      setCaptureError('Không thể xuất ảnh hoá đơn. Vui lòng thử lại.');
    } finally {
      scrollContainer.style.overflow = originalOverflow;
      scrollContainer.style.height = originalHeight;
      scrollContainer.style.maxHeight = originalMaxHeight;
      scrollContainer.style.flex = parentFlex;

      if (modalContainer) {
        modalContainer.style.maxHeight = originalModalMaxHeight;
      }

      setIsCapturing(false);
    }
  };

  const handleShareAgain = async () => {
    if (!cachedBlob) return;
    const file = new File([cachedBlob], cachedFileName || 'Hoa-don.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `Hoá đơn đối soát - ${MEO_NAME}`,
          text: `Hoá đơn đối soát cùng ${MEO_NAME}`,
        });
        setShareSuccess(true);
        setTimeout(() => setShareSuccess(false), 3000);
      } catch {
        // ignore cancelled share sheet
      }
    } else {
      const blobUrl = URL.createObjectURL(cachedBlob);
      const link = document.createElement('a');
      link.download = cachedFileName || 'Hoa-don.png';
      link.href = blobUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
    }
  };

  const handleInitSettle = () => {
    setPayAmount(isCredit ? '0' : formatNumberInput(Math.round(totalDebt).toString()));
    setStep('confirm');
  };

  const handleConfirmSettle = () => {
    const finalPayment = parseNumber(payAmount);
    const surplus = finalPayment - totalDebt;
    onSettle(
      activeTransactions.map((d) => d.id),
      finalPayment,
      surplus,
      selectedTargetAccount
    );
  };

  const mbTheme = getWalletVisualTheme(AccountType.MB);
  const tcbTheme = getWalletVisualTheme(AccountType.TCB);
  const nextCycleSurplus = parseNumber(payAmount) - totalDebt;

  return (
    <div className="fixed inset-0 bg-black/55 z-50 flex items-end sm:items-center justify-center sm:p-4 backdrop-blur-md">
      <div className="w-full max-w-md bg-white rounded-t-[32px] sm:rounded-[32px] overflow-hidden shadow-2xl flex flex-col max-h-[92vh] border border-black/[0.08] animate-slide-up">
        {/* Clean Apple Store Modal Header */}
        <div className="bg-white border-b border-black/[0.06] px-5 py-4 text-[#1d1d1f] flex justify-between items-center shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#6e6e73]">
              {isHistorical ? 'Hoá đơn đã quyết toán' : 'Quyết toán chi phí'}
            </p>
            <h2 className="font-semibold text-[17px] tracking-tight text-[#1d1d1f] truncate">
              {isHistorical
                ? `Biên lai · ${MEO_NAME}`
                : step === 'preview'
                ? `Đối soát cùng ${MEO_NAME}`
                : 'Xác nhận thanh toán'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hoá đơn đối soát"
            className="w-9 h-9 flex items-center justify-center bg-[#f5f5f7] hover:bg-[#e8e8ed] active:scale-95 rounded-full transition-colors text-[#6e6e73] hover:text-[#1d1d1f] shrink-0"
          >
            <span className="material-symbols-rounded text-lg">close</span>
          </button>
        </div>

        {captureError && (
          <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-2xl bg-[#ff3b30]/10 border border-[#ff3b30]/20 text-xs font-medium text-[#ff3b30] flex items-center justify-between gap-2 shrink-0">
            <span>{captureError}</span>
            <button type="button" onClick={() => setCaptureError(null)} className="text-[#ff3b30] hover:opacity-75">
              <span className="material-symbols-rounded text-base">close</span>
            </button>
          </div>
        )}

        {step === 'preview' ? (
          <>
            {/* Apple Store Clean Receipt Scroll Area */}
            <div className="flex-1 overflow-y-auto bg-[#f5f5f7] p-4 flex justify-center items-start">
              <div
                id="bill-receipt-node"
                className="bg-white w-full max-w-sm rounded-[24px] shadow-[0_2px_18px_rgba(0,0,0,0.04)] border border-black/[0.06] text-[#1d1d1f] px-5 py-6 font-sans text-sm leading-relaxed h-fit"
              >
                {/* Receipt Header (Zero-Pill Clean Editorial) */}
                <div className="text-center pb-5 border-b border-black/[0.07]">
                  <div className="w-10 h-10 rounded-full bg-[#1d1d1f] mx-auto flex items-center justify-center mb-3 text-white">
                    <span className="material-symbols-rounded text-lg">receipt_long</span>
                  </div>
                  <h1 className="text-[19px] font-bold text-[#1d1d1f] tracking-tight">
                    Hoá đơn đối soát
                  </h1>
                  <p className="text-xs text-[#6e6e73] font-medium mt-1">
                    {formatReceiptTimestamp(historicalDate)}
                    <span> · </span>
                    <span className="text-[#1d1d1f] font-semibold">Khách: {MEO_NAME}</span>
                  </p>
                  {isHistorical && (
                    <p className="text-[11px] font-semibold text-[#0071e3] mt-1">
                      Đã lưu trong lịch sử quyết toán
                    </p>
                  )}
                </div>

                {/* Unboxed 3-Metric Summary Strip */}
                <div className="grid grid-cols-3 divide-x divide-black/[0.07] py-3.5 border-b border-black/[0.07] text-center">
                  <div className="px-1.5 min-w-0">
                    <p className="text-[10.5px] font-medium text-[#6e6e73] truncate">Phần Mèo</p>
                    <p className="text-[12.5px] font-semibold text-[#1d1d1f] tabular-nums mt-0.5 truncate">
                      {formatCurrency(grossMeoCharge)}
                    </p>
                  </div>
                  <div className="px-1.5 min-w-0">
                    <p className="text-[10.5px] font-medium text-[#6e6e73] truncate">Mèo đã góp</p>
                    <p className="text-[12.5px] font-semibold text-[#1d7a34] tabular-nums mt-0.5 truncate">
                      -{formatCurrency(meoPaidTotal)}
                    </p>
                  </div>
                  <div className="px-1.5 min-w-0">
                    <p className="text-[10.5px] font-medium text-[#6e6e73] truncate">
                      {isCredit ? 'Mèo dư có' : 'Chốt trả'}
                    </p>
                    <p
                      className={`text-[12.5px] font-bold tabular-nums mt-0.5 truncate ${
                        isCredit ? 'text-[#1d7a34]' : 'text-[#1d1d1f]'
                      }`}
                    >
                      {formatCurrency(Math.abs(totalDebt))}
                    </p>
                  </div>
                </div>

                {/* Grouped Itemized Sections */}
                <div className="py-4 space-y-5 border-b border-black/[0.07]">
                  {showBaseFee && (
                    <div className="flex justify-between items-center text-xs pb-2 border-b border-black/[0.05]">
                      <span className="font-medium text-[#1d7a34]">Quỹ đầu kỳ</span>
                      <span className="font-semibold text-[#1d7a34] tabular-nums">
                        -{formatCurrency(BASE_FEE)}
                      </span>
                    </div>
                  )}

                  {activeTransactions.length === 0 ? (
                    <p className="text-center text-[#6e6e73] py-4 text-xs">
                      Không có khoản mục phát sinh trong kỳ này.
                    </p>
                  ) : (
                    <>
                      {/* Group 1: Shared 50/50 */}
                      {sharedItems.length > 0 && (
                        <div className="space-y-2.5">
                          <div className="flex items-baseline justify-between gap-2 pb-1 border-b border-black/[0.05]">
                            <span className="text-[11px] font-semibold text-[#6e6e73]">
                              Chi chung (50/50) · {sharedItems.length} món
                            </span>
                            <span className="text-[11px] font-semibold text-[#1d1d1f] tabular-nums">
                              Mèo chịu {formatCurrency(sharedMeoTotal)}
                            </span>
                          </div>

                          <div className="space-y-2.5">
                            {sharedItems.map((t) => (
                              <div key={t.id} className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <p className="text-[13px] font-medium text-[#1d1d1f] leading-snug">
                                    {t.description}
                                  </p>
                                  <p className="text-[11px] text-[#6e6e73] tabular-nums">
                                    {formatDate(t.date)} · Tổng {formatCurrency(t.amount)} (50%)
                                  </p>
                                </div>
                                <span className="text-[13px] font-semibold text-[#1d1d1f] tabular-nums shrink-0 pt-0.5">
                                  {formatCurrency(t.amount / 2)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Group 2: Mèo dùng riêng (100%) */}
                      {meoOnlyItems.length > 0 && (
                        <div className="space-y-2.5">
                          <div className="flex items-baseline justify-between gap-2 pb-1 border-b border-black/[0.05]">
                            <span className="text-[11px] font-semibold text-[#6e6e73]">
                              Mèo dùng riêng · {meoOnlyItems.length} món
                            </span>
                            <span className="text-[11px] font-semibold text-[#1d1d1f] tabular-nums">
                              Mèo chịu {formatCurrency(meoOnlyTotal)}
                            </span>
                          </div>

                          <div className="space-y-2.5">
                            {meoOnlyItems.map((t) => (
                              <div key={t.id} className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <p className="text-[13px] font-medium text-[#1d1d1f] leading-snug">
                                    {t.description}
                                  </p>
                                  <p className="text-[11px] text-[#6e6e73]">
                                    {formatDate(t.date)} · Tính riêng 100%
                                  </p>
                                </div>
                                <span className="text-[13px] font-semibold text-[#1d1d1f] tabular-nums shrink-0 pt-0.5">
                                  {formatCurrency(t.amount)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Group 3: Mèo đã trả & đóng quỹ */}
                      {meoPaidItems.length > 0 && (
                        <div className="space-y-2.5">
                          <div className="flex items-baseline justify-between gap-2 pb-1 border-b border-black/[0.05]">
                            <span className="text-[11px] font-semibold text-[#1d7a34]">
                              Mèo đã trả & đóng quỹ · {meoPaidItems.length} khoản
                            </span>
                            <span className="text-[11px] font-semibold text-[#1d7a34] tabular-nums">
                              -{formatCurrency(meoPaidTotal)}
                            </span>
                          </div>

                          <div className="space-y-2.5">
                            {meoPaidItems.map((t) => (
                              <div key={t.id} className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                  <p className="text-[13px] font-medium text-[#1d7a34] leading-snug">
                                    {t.description}
                                  </p>
                                  <p className="text-[11px] text-[#6e6e73]">
                                    {formatDate(t.date)} ·{' '}
                                    {t.type === TransactionType.INCOME ? 'Đóng quỹ / dư kỳ' : 'Mèo trả trực tiếp'}
                                  </p>
                                </div>
                                <span className="text-[13px] font-semibold text-[#1d7a34] tabular-nums shrink-0 pt-0.5">
                                  -{formatCurrency(t.amount)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Final Apple Store Statement Total */}
                <div className="pt-4 space-y-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-[#1d1d1f]">
                        {isCredit ? 'Số dư còn có của Mèo' : 'Tổng Mèo cần thanh toán'}
                      </p>
                      <p className="text-[11px] text-[#6e6e73]">
                        {activeTransactions.length} khoản mục trong kỳ
                      </p>
                    </div>
                    <span
                      className={`text-[24px] leading-tight font-bold tracking-[-0.03em] tabular-nums shrink-0 ${
                        isCredit ? 'text-[#1d7a34]' : 'text-[#1d1d1f]'
                      }`}
                    >
                      {formatCurrency(Math.abs(totalDebt))}
                    </span>
                  </div>

                  {isHistorical && historicalTotalPaid > 0 && (
                    <div className="flex justify-between items-center pt-2 border-t border-black/[0.05] text-[#1d7a34] text-xs">
                      <span className="font-medium">Đã thanh toán thực tế</span>
                      <span className="font-semibold text-sm tabular-nums">
                        {formatCurrency(historicalTotalPaid)}
                      </span>
                    </div>
                  )}

                  {isCredit && (
                    <p className="text-[11px] text-[#1d7a34] font-medium pt-1">
                      Số dư dương này sẽ tự động trừ vào kỳ đối soát tiếp theo.
                    </p>
                  )}

                  <div className="text-center pt-4 border-t border-black/[0.05] text-[11px] text-[#86868b] font-medium">
                    Me &amp; Mèo Finance · Biên lai đối soát
                  </div>
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="p-4 bg-white border-t border-black/[0.06] flex flex-col gap-2.5 shrink-0 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
              <button
                type="button"
                onClick={handleDownloadImage}
                disabled={isCapturing}
                className="w-full min-h-[46px] py-3 bg-[#f5f5f7] hover:bg-[#e8e8ed] active:scale-[0.98] text-[#1d1d1f] font-semibold rounded-full text-xs sm:text-sm transition-all flex justify-center items-center gap-2 border border-black/[0.05]"
              >
                {isCapturing ? (
                  <span className="flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                    <span>Đang tạo ảnh hoá đơn...</span>
                  </span>
                ) : (
                  <>
                    <span className="material-symbols-rounded text-base text-[#0071e3]">ios_share</span>
                    <span>Lưu / Chia sẻ ảnh hoá đơn</span>
                  </>
                )}
              </button>

              {!isHistorical && (
                <button
                  type="button"
                  onClick={handleInitSettle}
                  className="w-full min-h-[50px] py-3.5 font-semibold rounded-full text-sm active:scale-[0.98] transition-all flex justify-center items-center gap-2 bg-[#1d1d1f] hover:bg-black text-white shadow-sm"
                >
                  <span className="material-symbols-rounded text-base">check_circle</span>
                  <span>{isCredit ? 'Xác nhận kết chuyển số dư' : 'Xác nhận thanh toán nợ'}</span>
                </button>
              )}
            </div>
          </>
        ) : (
          /* Step 2: Streamlined Payment Confirmation with Synchronized Metallic Bank Cards */
          <div className="p-5 sm:p-6 bg-white flex-1 flex flex-col justify-between overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
            <div className="space-y-5">
              {/* Calm Hero Summary */}
              <div className="py-2 text-center border-b border-black/[0.06] pb-4">
                <p className="text-xs text-[#6e6e73] font-medium mb-1">
                  {isCredit ? 'Số dư kết chuyển của Mèo' : 'Số tiền Mèo cần thanh toán'}
                </p>
                <p
                  className={`text-[30px] leading-tight font-bold tracking-[-0.03em] tabular-nums ${
                    isCredit ? 'text-[#1d7a34]' : 'text-[#1d1d1f]'
                  }`}
                >
                  {formatCurrency(Math.abs(totalDebt))}
                </p>
                {isCredit && (
                  <p className="text-[11px] text-[#1d7a34] mt-1 font-medium">
                    Khoản dư sẽ được ghi nhận vào chu kỳ tiếp theo
                  </p>
                )}
              </div>

              {/* Synchronized Frosted Metallic Wallet Selector (MB Bank / Techcombank) */}
              <div>
                <p className="text-xs font-medium text-[#6e6e73] mb-2">
                  {isCredit ? 'Tài khoản nhận kết chuyển' : 'Ví nhận tiền từ Mèo'}
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  {[
                    { id: AccountType.MB, name: 'MB Bank', subtitle: 'Quân đội', theme: mbTheme, icon: 'account_balance' },
                    { id: AccountType.TCB, name: 'Techcombank', subtitle: 'Kỹ thương', theme: tcbTheme, icon: 'credit_card' },
                  ].map((wallet) => {
                    const isSelected = selectedTargetAccount === wallet.id;
                    return (
                      <button
                        key={wallet.id}
                        type="button"
                        onClick={() => setSelectedTargetAccount(wallet.id)}
                        className={`relative rounded-2xl p-3.5 text-left transition-all active:scale-[0.98] overflow-hidden border ${
                          isSelected
                            ? `${wallet.theme.metallicBgClass} text-white border-white/25 shadow-md`
                            : 'bg-[#f5f5f7] text-[#1d1d1f] border-black/[0.05] hover:bg-[#ebebf0]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div
                            className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                              isSelected ? 'bg-white/15 text-white border border-white/20' : 'bg-white text-[#1d1d1f]'
                            }`}
                          >
                            <span className="material-symbols-rounded text-base">{wallet.icon}</span>
                          </div>
                          {isSelected && (
                            <span className="material-symbols-rounded text-base text-white">check_circle</span>
                          )}
                        </div>
                        <p className={`text-xs font-semibold leading-tight ${isSelected ? 'text-white' : 'text-[#1d1d1f]'}`}>
                          {wallet.name}
                        </p>
                        <p className={`text-[11px] truncate ${isSelected ? 'text-white/75' : 'text-[#6e6e73]'}`}>
                          {wallet.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Actual Paid Amount Input (Non-zoom 16px+, no aggressive autoFocus) */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-[#6e6e73]">
                    Số tiền thực chuyển ({selectedTargetAccount === AccountType.TCB ? 'Techcombank' : 'MB Bank'})
                  </label>
                  {!isCredit && totalDebt > 0 && parseNumber(payAmount) !== Math.round(totalDebt) && (
                    <button
                      type="button"
                      onClick={() => setPayAmount(formatNumberInput(Math.round(totalDebt).toString()))}
                      className="text-[11px] font-semibold text-[#0071e3] hover:underline"
                    >
                      Đúng số nợ
                    </button>
                  )}
                </div>
                <div className="flex items-center bg-[#f5f5f7] border border-black/[0.06] focus-within:border-[#0071e3]/50 focus-within:bg-white rounded-2xl px-4 py-3 transition-colors">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={payAmount}
                    onChange={(e) => setPayAmount(formatNumberInput(e.target.value))}
                    className="w-full bg-transparent text-2xl font-bold text-[#1d1d1f] outline-none tabular-nums"
                    placeholder="0"
                  />
                  <span className="text-base font-semibold text-[#6e6e73] ml-1.5 shrink-0">₫</span>
                </div>
              </div>

              <div className="flex justify-between items-center py-3 border-t border-black/[0.06]">
                <span className="text-xs text-[#6e6e73] font-medium">Số dư còn lại (kỳ sau)</span>
                <span
                  className={`text-base font-semibold tabular-nums ${
                    nextCycleSurplus >= 0 ? 'text-[#1d7a34]' : 'text-[#ff3b30]'
                  }`}
                >
                  {nextCycleSurplus > 0 ? '+' : ''}
                  {formatCurrency(nextCycleSurplus)}
                </span>
              </div>
            </div>

            <div className="pt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => setStep('preview')}
                className="flex-1 min-h-[48px] py-3 bg-[#f5f5f7] text-[#1d1d1f] font-semibold rounded-full text-sm hover:bg-[#e8e8ed] active:scale-[0.98] transition-all"
              >
                Quay lại
              </button>
              <button
                type="button"
                onClick={handleConfirmSettle}
                className="flex-[2] min-h-[48px] py-3 bg-[#1d1d1f] hover:bg-black text-white font-semibold rounded-full text-sm active:scale-[0.98] transition-all shadow-sm"
              >
                {isCredit
                  ? `Kết chuyển vào ${selectedTargetAccount === AccountType.TCB ? 'TCB' : 'MB'}`
                  : `Hoàn tất (${selectedTargetAccount === AccountType.TCB ? 'TCB' : 'MB'})`}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* iOS & Mobile Image Preview & Save Modal */}
      {previewImageUrl && (
        <div className="fixed inset-0 z-60 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 pt-safe pb-safe">
          <div className="bg-white w-full max-w-sm rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh] border border-black/[0.08]">
            <div className="px-5 py-3.5 bg-white border-b border-black/[0.06] flex items-center justify-between">
              <div>
                <p className="text-[11px] text-[#6e6e73] font-medium">Hoá đơn đã kết xuất</p>
                <h3 className="text-sm font-semibold text-[#1d1d1f]">Xem &amp; Lưu ảnh hoá đơn</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewImageUrl(null)}
                aria-label="Đóng xem ảnh hoá đơn"
                className="w-8 h-8 rounded-full bg-[#f5f5f7] hover:bg-[#e8e8ed] active:scale-95 flex items-center justify-center text-[#6e6e73]"
              >
                <span className="material-symbols-rounded text-base">close</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 bg-[#f5f5f7] flex flex-col items-center">
              <img
                src={previewImageUrl}
                alt="Ảnh hoá đơn đối soát"
                className="w-full max-w-[320px] rounded-2xl shadow-sm border border-black/[0.06] bg-white pointer-events-auto"
              />

              <div className="mt-3 w-full max-w-[320px] bg-white p-3.5 rounded-2xl border border-black/[0.06] text-left space-y-1 shadow-xs">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0071e3]">
                  <span className="material-symbols-rounded text-base">touch_app</span>
                  <span>Mẹo lưu ảnh nhanh trên iPhone</span>
                </div>
                <p className="text-[11px] text-[#6e6e73] leading-relaxed">
                  Chạm và giữ vào ảnh khoảng 1 giây rồi chọn <strong>Lưu vào Ảnh</strong>, hoặc bấm nút chia sẻ bên dưới để gửi qua Zalo / iMessage.
                </p>
              </div>
            </div>

            <div className="p-3.5 bg-white border-t border-black/[0.06] space-y-2">
              <button
                type="button"
                onClick={handleShareAgain}
                className="w-full min-h-[44px] py-3 bg-[#1d1d1f] hover:bg-black active:scale-[0.98] text-white font-semibold rounded-full text-xs flex items-center justify-center gap-1.5 shadow-sm transition-all"
              >
                <span className="material-symbols-rounded text-base text-[#34c759]">
                  {shareSuccess ? 'check_circle' : 'ios_share'}
                </span>
                <span>{shareSuccess ? 'Đã mở menu chia sẻ / lưu ảnh' : 'Lưu vào Ảnh / Chia sẻ'}</span>
              </button>

              <button
                type="button"
                onClick={() => setPreviewImageUrl(null)}
                className="w-full min-h-[40px] py-2.5 bg-[#f5f5f7] hover:bg-[#e8e8ed] active:scale-[0.98] text-[#1d1d1f] font-medium rounded-full text-xs transition-all"
              >
                Đóng lại
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};