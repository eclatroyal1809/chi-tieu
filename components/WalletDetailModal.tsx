import React, { useEffect, useMemo, useState } from 'react';
import { Account, AccountType, SplitType, Transaction, TransactionType } from '../types';
import { getWalletVisualTheme } from './AccountCard';

interface WalletDetailModalProps {
  account: Account | null;
  totalBalance: number;
  transactions: Transaction[];
  accounts: Account[];
  onClose: () => void;
  onUpdateBalance: (id: string, newBalance: number) => Promise<void> | void;
  onTransferFromWallet: (accountId: AccountType) => void;
  onQuickExpenseOrTopUp: (accountId: AccountType) => void;
  onViewHistoryForWallet: (accountId: AccountType) => void;
  onEditTransaction?: (tx: Transaction) => void;
}

const formatCurrency = (amount: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);

const formatNumberInput = (value: string) => {
  const raw = value.replace(/\D/g, '');
  if (!raw) return '';
  return new Intl.NumberFormat('vi-VN').format(parseInt(raw, 10));
};

export const WalletDetailModal: React.FC<WalletDetailModalProps> = ({
  account,
  totalBalance,
  transactions,
  accounts,
  onClose,
  onUpdateBalance,
  onTransferFromWallet,
  onQuickExpenseOrTopUp,
  onViewHistoryForWallet,
  onEditTransaction,
}) => {
  const [isEditingBalance, setIsEditingBalance] = useState(false);
  const [balanceInput, setBalanceInput] = useState('');
  const [isSavingBalance, setIsSavingBalance] = useState(false);

  useEffect(() => {
    setIsEditingBalance(false);
    setBalanceInput(account ? formatNumberInput(Math.max(0, Math.round(account.balance)).toString()) : '');
  }, [account?.id]);

  const walletStats = useMemo(() => {
    if (!account) {
      return {
        monthlyInflow: 0,
        monthlyOutflow: 0,
        totalWalletTxCount: 0,
        recentTxs: [] as Transaction[],
      };
    }

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    const walletTxs = transactions
      .filter((t) => t.accountId === account.id || t.toAccountId === account.id)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    let monthlyInflow = 0;
    let monthlyOutflow = 0;

    walletTxs.forEach((t) => {
      const ts = new Date(t.date).getTime();
      if (Number.isNaN(ts) || ts < monthStart) return;

      if (t.type === TransactionType.TRANSFER) {
        if (t.toAccountId === account.id) {
          monthlyInflow += t.amount;
        } else if (t.accountId === account.id) {
          monthlyOutflow += t.amount;
        }
        return;
      }

      if (t.type === TransactionType.INCOME || t.type === TransactionType.SETTLEMENT) {
        if (t.accountId === account.id) {
          monthlyInflow += t.amount;
        }
        return;
      }

      if (t.type === TransactionType.EXPENSE && t.accountId === account.id && t.splitType !== SplitType.MEO_PAID) {
        monthlyOutflow += t.amount;
      }
    });

    return {
      monthlyInflow,
      monthlyOutflow,
      totalWalletTxCount: walletTxs.length,
      recentTxs: walletTxs.slice(0, 5),
    };
  }, [account, transactions]);

  if (!account) return null;

  const theme = getWalletVisualTheme(account.id);
  const sharePercent =
    totalBalance > 0
      ? Math.max(0, Math.min(100, Math.round((Math.max(0, account.balance) / totalBalance) * 100)))
      : 0;
  const isSavingAccount = account.id === AccountType.SAVING;

  const handleSaveBalance = async () => {
    const clean = balanceInput.replace(/\D/g, '');
    const parsed = clean ? parseInt(clean, 10) : 0;
    setIsSavingBalance(true);
    try {
      await onUpdateBalance(account.id, parsed);
      setIsEditingBalance(false);
    } finally {
      setIsSavingBalance(false);
    }
  };

  const getSplitLabel = (tx: Transaction) => {
    if (tx.type === TransactionType.TRANSFER) {
      if (tx.toAccountId === account.id) {
        const fromName = accounts.find((a) => a.id === tx.accountId)?.name || tx.accountId;
        return `Nhận từ ${fromName}`;
      }
      const toName = accounts.find((a) => a.id === tx.toAccountId)?.name || tx.toAccountId || '';
      return `Chuyển sang ${toName}`;
    }
    if (tx.type === TransactionType.INCOME) return 'Thu nhập';
    if (tx.type === TransactionType.SETTLEMENT) return 'Quyết toán';
    switch (tx.splitType) {
      case SplitType.SHARED:
        return 'Chung 50/50';
      case SplitType.MEO_ONLY:
        return 'Mèo dùng';
      case SplitType.MEO_PAID:
        return 'Mèo trả';
      default:
        return 'Tôi dùng';
    }
  };

  const getTxSignAndColor = (tx: Transaction) => {
    if (tx.type === TransactionType.TRANSFER) {
      if (tx.toAccountId === account.id) {
        return { sign: '+', isPositive: true, isNeutral: false };
      }
      return { sign: '-', isPositive: false, isNeutral: false };
    }
    if (tx.type === TransactionType.INCOME || tx.type === TransactionType.SETTLEMENT) {
      return { sign: '+', isPositive: true, isNeutral: false };
    }
    if (tx.splitType === SplitType.MEO_PAID) {
      return { sign: '', isPositive: false, isNeutral: true };
    }
    return { sign: '-', isPositive: false, isNeutral: false };
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      <div className="bg-white w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-[32px] shadow-2xl relative z-10 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] animate-slide-up border-t border-black/[0.06]">
        {/* Top Bank Accent Ribbon */}
        <div className={`h-1 w-full ${theme.ribbonClass}`} />

        <div className="p-5 sm:p-6 space-y-5">
          <div className="w-10 h-1 bg-black/15 rounded-full mx-auto -mt-1" />

          {/* Header */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-11 h-11 rounded-2xl flex items-center justify-center border ${theme.chipClass} shrink-0`}
              >
                <span className="material-symbols-rounded text-xl">{account.icon || 'credit_card'}</span>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-semibold tracking-tight text-[#1d1d1f] truncate">
                    {account.name}
                  </h3>
                  <span className="text-[10px] font-mono font-semibold text-[#6e6e73] shrink-0">
                    {theme.cardCode}
                  </span>
                </div>
                <p className="text-xs text-[#6e6e73] font-medium truncate">
                  {theme.subtitle} · {walletStats.totalWalletTxCount} giao dịch
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng chi tiết ví"
              className="w-10 h-10 rounded-full bg-[#f5f5f7] hover:bg-[#e8e8ed] flex items-center justify-center text-[#6e6e73] hover:text-[#1d1d1f] transition-colors shrink-0"
            >
              <span className="material-symbols-rounded text-lg">close</span>
            </button>
          </div>

          {/* Balance Hero + Inline Balance Edit (Hairline Apple Wallet Pass Style) */}
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#6e6e73] mb-1">
                  Số dư khả dụng
                </p>
                {!isEditingBalance ? (
                  <p className="text-[30px] leading-tight font-bold tracking-[-0.03em] text-[#1d1d1f] tabular-nums">
                    {formatCurrency(account.balance)}
                  </p>
                ) : (
                  <div className="flex items-center gap-1.5 mt-1">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoFocus
                      value={balanceInput}
                      onChange={(e) => setBalanceInput(formatNumberInput(e.target.value))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveBalance();
                        if (e.key === 'Escape') {
                          setIsEditingBalance(false);
                          setBalanceInput(formatNumberInput(Math.max(0, Math.round(account.balance)).toString()));
                        }
                      }}
                      className="w-full max-w-[200px] bg-[#f2f2f7] rounded-xl px-3 py-2 text-lg font-semibold text-[#1d1d1f] tabular-nums outline-none focus:ring-2 focus:ring-[#0071e3]"
                    />
                    <span className="text-xs font-semibold text-[#6e6e73]">₫</span>
                  </div>
                )}
              </div>

              {!isEditingBalance ? (
                <button
                  type="button"
                  onClick={() => {
                    setBalanceInput(formatNumberInput(Math.max(0, Math.round(account.balance)).toString()));
                    setIsEditingBalance(true);
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#f2f2f7] hover:bg-[#e5e5ea] text-xs font-semibold text-[#0071e3] flex items-center gap-1 active:scale-95 transition-all shrink-0"
                >
                  <span className="material-symbols-rounded text-sm">edit</span>
                  Sửa số dư
                </button>
              ) : (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isSavingBalance}
                    onClick={() => setIsEditingBalance(false)}
                    className="min-h-[38px] px-3 py-1.5 rounded-full bg-[#f2f2f7] text-xs font-medium text-[#6e6e73]"
                  >
                    Huỷ
                  </button>
                  <button
                    type="button"
                    disabled={isSavingBalance}
                    onClick={handleSaveBalance}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#1d1d1f] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {isSavingBalance ? 'Đang lưu...' : 'Lưu'}
                  </button>
                </div>
              )}
            </div>

            {/* Share bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-[#6e6e73]">
                <span>Tỉ trọng tổng tài sản</span>
                <span className="font-semibold text-[#1d1d1f] tabular-nums">{sharePercent}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-black/[0.06] overflow-hidden">
                <div
                  className={`h-full rounded-full ${theme.progressClass} transition-all duration-300`}
                  style={{ width: `${Math.max(sharePercent, account.balance > 0 ? 4 : 0)}%` }}
                />
              </div>
            </div>
          </div>

          {/* Hairline Monthly Cashflow Strip */}
          <div className="grid grid-cols-2 divide-x divide-black/[0.06] py-3 border-y border-black/[0.06]">
            <div className="pr-3">
              <p className="text-xs font-medium text-[#6e6e73] mb-0.5">
                Vào ví tháng này
              </p>
              <p className="text-base font-semibold text-[#1b7f37] tabular-nums">
                +{formatCurrency(walletStats.monthlyInflow)}
              </p>
            </div>
            <div className="pl-4">
              <p className="text-xs font-medium text-[#6e6e73] mb-0.5">
                Ra ví tháng này
              </p>
              <p className="text-base font-semibold text-[#1d1d1f] tabular-nums">
                -{formatCurrency(walletStats.monthlyOutflow)}
              </p>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onTransferFromWallet(account.id)}
              className="min-h-[44px] px-3.5 py-2.5 rounded-full bg-[#f2f2f7] hover:bg-[#e5e5ea] text-[#1d1d1f] text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-rounded text-base text-[#0071e3]">swap_horiz</span>
              <span>Chuyển từ ví này</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickExpenseOrTopUp(account.id)}
              className="min-h-[44px] px-3.5 py-2.5 rounded-full bg-[#1d1d1f] hover:bg-black text-white text-xs font-semibold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-rounded text-base">
                {isSavingAccount ? 'savings' : 'add'}
              </span>
              <span>{isSavingAccount ? 'Nạp vào Tiết kiệm' : 'Ghi chi tiêu ví này'}</span>
            </button>
          </div>

          {/* Recent Transactions for this Wallet */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between px-0.5">
              <p className="text-xs font-semibold text-[#6e6e73]">
                Giao dịch gần đây của ví
              </p>
              <span className="text-xs font-medium text-[#86868b] tabular-nums">
                {walletStats.recentTxs.length} / {walletStats.totalWalletTxCount}
              </span>
            </div>

            {walletStats.recentTxs.length === 0 ? (
              <div className="bg-[#f2f2f7] rounded-2xl p-6 text-center">
                <span className="material-symbols-rounded text-2xl text-[#86868b] mb-1">receipt_long</span>
                <p className="text-xs font-medium text-[#6e6e73]">Chưa có giao dịch nào phát sinh trên ví này.</p>
              </div>
            ) : (
              <div className="bg-[#f2f2f7] rounded-2xl divide-y divide-black/[0.05] overflow-hidden">
                {walletStats.recentTxs.map((tx) => {
                  const { sign, isPositive, isNeutral } = getTxSignAndColor(tx);
                  const dateLabel = new Date(tx.date).toLocaleDateString('vi-VN');
                  const splitLabel = getSplitLabel(tx);

                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => onEditTransaction?.(tx)}
                      className="w-full px-3.5 py-3 text-left flex items-center justify-between gap-3 hover:bg-black/[0.02] active:bg-black/[0.04] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                            isPositive
                              ? 'bg-[#34c759]/15 text-[#1b7f37]'
                              : tx.type === TransactionType.TRANSFER
                              ? 'bg-[#0071e3]/12 text-[#0071e3]'
                              : 'bg-white text-[#1d1d1f]'
                          }`}
                        >
                          <span className="material-symbols-rounded text-sm">
                            {tx.type === TransactionType.TRANSFER
                              ? 'swap_horiz'
                              : isPositive
                              ? 'arrow_downward'
                              : 'arrow_upward'}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1">
                            <p className="text-[13px] font-medium text-[#1d1d1f] truncate">
                              {tx.description}
                            </p>
                            {tx.isSettled && tx.type !== TransactionType.SETTLEMENT && tx.settlementId && (
                              <span
                                className="material-symbols-rounded text-xs text-[#0071e3] shrink-0"
                                title="Đã quyết toán"
                              >
                                verified
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#6e6e73] font-medium truncate">
                            {dateLabel} · {splitLabel}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p
                          className={`text-[13px] font-semibold tabular-nums ${
                            isPositive
                              ? 'text-[#1b7f37]'
                              : isNeutral
                              ? 'text-[#6e6e73]'
                              : 'text-[#1d1d1f]'
                          }`}
                        >
                          {sign}
                          {formatCurrency(tx.amount)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => onViewHistoryForWallet(account.id)}
              className="w-full min-h-[44px] py-2.5 rounded-full bg-[#f2f2f7] hover:bg-[#e5e5ea] text-xs font-semibold text-[#0071e3] flex items-center justify-center gap-1 active:scale-[0.98] transition-all"
            >
              <span>Xem tất cả trong Lịch sử</span>
              <span className="material-symbols-rounded text-sm">arrow_forward</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
