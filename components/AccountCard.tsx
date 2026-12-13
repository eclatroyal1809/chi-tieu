import React, { useState } from 'react';
import { Account, AccountType } from '../types';

interface AccountCardProps {
  account: Account;
  onUpdateBalance: (id: string, newBalance: number) => void;
}

export const AccountCard: React.FC<AccountCardProps> = ({ account, onUpdateBalance }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [tempBalance, setTempBalance] = useState('');

  const formatNumberInput = (value: string) => {
    const raw = value.replace(/\D/g, '');
    if (!raw) return '';
    return new Intl.NumberFormat('vi-VN').format(parseInt(raw, 10));
  };

  const handleStartEdit = () => {
    setTempBalance(formatNumberInput(account.balance.toString()));
    setIsEditing(true);
  };

  const handleCancel = () => {
    setIsEditing(false);
    setTempBalance('');
  };

  const handleSave = () => {
    const raw = tempBalance.replace(/\./g, '');
    const val = parseFloat(raw);
    if (!isNaN(val)) {
      onUpdateBalance(account.id, val);
    }
    setIsEditing(false);
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
  };

  // Pure White Apple Card aesthetic with delicate brand accents
  const getCardTheme = (type: AccountType) => {
    switch (type) {
      case AccountType.MB:
        return {
          chip: 'bg-[#003399]/10 border-[#003399]/20 text-[#003399]',
          tag: 'MB Bank',
        };
      case AccountType.TCB:
        return {
          chip: 'bg-[#e3001b]/10 border-[#e3001b]/20 text-[#e3001b]',
          tag: 'Techcombank',
        };
      case AccountType.SAVING:
        return {
          chip: 'bg-[#5856d6]/10 border-[#5856d6]/20 text-[#5856d6]',
          tag: 'Tiết kiệm',
        };
      case AccountType.TET_SAVING:
        return {
          chip: 'bg-[#ff2d55]/10 border-[#ff2d55]/20 text-[#ff2d55]',
          tag: 'Ăn Tết',
        };
      case AccountType.CASH:
      default:
        return {
          chip: 'bg-[#34c759]/10 border-[#34c759]/20 text-[#34c759]',
          tag: 'Tiền mặt',
        };
    }
  };

  const theme = getCardTheme(account.id);

  return (
    <div
      className="bg-white rounded-[24px] p-4 text-[#1d1d1f] flex flex-col justify-between min-h-[144px] relative overflow-hidden border border-black/[0.06] shadow-[0_4px_20px_rgba(0,0,0,0.02)] hover:shadow-[0_8px_24px_rgba(0,0,0,0.05)] transition-all duration-200"
    >
      {/* Subtle Apple Card pearl titanium sheen */}
      <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-bl from-black/[0.02] to-transparent rounded-full -mr-10 -mt-10 pointer-events-none"></div>

      {/* Card Header: Chip & Account Info */}
      <div className="flex items-center justify-between z-10">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center border ${theme.chip} shrink-0`}>
            <span className="material-symbols-rounded text-base">{account.icon || 'credit_card'}</span>
          </div>
          <div className="min-w-0">
            <h4 className="font-semibold text-xs tracking-tight text-[#1d1d1f] truncate">{account.name}</h4>
            <p className="text-[11px] text-[#6e6e73] font-medium truncate">{theme.tag}</p>
          </div>
        </div>

        <span className="material-symbols-rounded text-black/20 text-base shrink-0" aria-hidden="true">
          contactless
        </span>
      </div>

      {/* Card Footer: Balance & Explicit Touch Edit */}
      <div className="mt-auto z-10 pt-2">
        <p className="text-[11px] text-[#6e6e73] font-medium mb-1">Số dư khả dụng</p>
        {isEditing ? (
          <div className="space-y-2">
            <input
              type="text"
              inputMode="numeric"
              className="w-full text-sm font-semibold tracking-tight border-b-2 border-[#0071e3] pb-1 focus:outline-none bg-transparent placeholder-black/30 text-[#1d1d1f] tabular-nums"
              value={tempBalance}
              onChange={(e) => setTempBalance(formatNumberInput(e.target.value))}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSave();
                if (e.key === 'Escape') handleCancel();
              }}
              aria-label={`Chỉnh sửa số dư ${account.name}`}
            />
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCancel}
                className="flex-1 min-h-[34px] rounded-full bg-[#f5f5f7] hover:bg-[#e8e8ed] text-[#1d1d1f] text-[11px] font-semibold active:scale-95 transition-all"
              >
                Huỷ
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="flex-1 min-h-[34px] rounded-full bg-[#1d1d1f] hover:bg-black text-white text-[11px] font-semibold active:scale-95 transition-all"
              >
                Lưu
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleStartEdit}
            className="w-full min-h-[40px] -mx-1.5 px-1.5 rounded-xl text-left hover:bg-[#f5f5f7] active:bg-[#e8e8ed] transition-colors flex items-center justify-between gap-1 cursor-pointer group"
            title="Chạm để sửa số dư"
          >
            <span className="text-[15px] font-semibold tracking-tight text-[#1d1d1f] group-hover:text-[#0071e3] transition-colors tabular-nums truncate">
              {formatCurrency(account.balance)}
            </span>
            <span className="material-symbols-rounded text-sm text-[#86868b] group-hover:text-[#0071e3] shrink-0">
              edit
            </span>
          </button>
        )}
      </div>
    </div>
  );
};