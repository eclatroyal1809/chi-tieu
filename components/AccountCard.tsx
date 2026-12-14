import React from 'react';
import { Account, AccountType } from '../types';

export interface WalletVisualTheme {
  accentHex: string;
  ribbonClass: string;
  chipClass: string;
  glowClass: string;
  progressClass: string;
  subtitle: string;
  cardCode: string;
}

export const getWalletVisualTheme = (type: AccountType): WalletVisualTheme => {
  switch (type) {
    case AccountType.MB:
      return {
        accentHex: '#003399',
        ribbonClass: 'bg-gradient-to-r from-[#003399] via-[#1a56db] to-[#60a5fa]',
        chipClass: 'bg-[#003399]/10 border-[#003399]/15 text-[#003399]',
        glowClass: 'from-[#003399]/[0.07] via-[#003399]/[0.02] to-transparent',
        progressClass: 'bg-[#003399]',
        subtitle: 'Ngân hàng Quân đội',
        cardCode: 'MB · DEBIT',
      };
    case AccountType.TCB:
      return {
        accentHex: '#e3001b',
        ribbonClass: 'bg-gradient-to-r from-[#b30015] via-[#e3001b] to-[#fb7185]',
        chipClass: 'bg-[#e3001b]/10 border-[#e3001b]/15 text-[#e3001b]',
        glowClass: 'from-[#e3001b]/[0.07] via-[#e3001b]/[0.02] to-transparent',
        progressClass: 'bg-[#e3001b]',
        subtitle: 'Ngân hàng Kỹ thương',
        cardCode: 'TCB · PRIORITY',
      };
    case AccountType.SAVING:
      return {
        accentHex: '#5856d6',
        ribbonClass: 'bg-gradient-to-r from-[#4338ca] via-[#5856d6] to-[#818cf8]',
        chipClass: 'bg-[#5856d6]/10 border-[#5856d6]/15 text-[#5856d6]',
        glowClass: 'from-[#5856d6]/[0.07] via-[#5856d6]/[0.02] to-transparent',
        progressClass: 'bg-[#5856d6]',
        subtitle: 'Quỹ tích luỹ',
        cardCode: 'SAVING · VAULT',
      };
    case AccountType.TET_SAVING:
      return {
        accentHex: '#ff2d55',
        ribbonClass: 'bg-gradient-to-r from-[#e11d48] via-[#ff2d55] to-[#fb7185]',
        chipClass: 'bg-[#ff2d55]/10 border-[#ff2d55]/15 text-[#ff2d55]',
        glowClass: 'from-[#ff2d55]/[0.07] via-[#ff2d55]/[0.02] to-transparent',
        progressClass: 'bg-[#ff2d55]',
        subtitle: 'Mục tiêu Tết',
        cardCode: 'GOAL · TET',
      };
    case AccountType.CASH:
    default:
      return {
        accentHex: '#248a3d',
        ribbonClass: 'bg-gradient-to-r from-[#1d7a34] via-[#34c759] to-[#6ee7b7]',
        chipClass: 'bg-[#34c759]/12 border-[#34c759]/20 text-[#1d7a34]',
        glowClass: 'from-[#34c759]/[0.08] via-[#34c759]/[0.02] to-transparent',
        progressClass: 'bg-[#34c759]',
        subtitle: 'Chi tiêu trực tiếp',
        cardCode: 'CASH · VND',
      };
  }
};

interface AccountCardProps {
  account: Account;
  onSelect: () => void;
}

export const AccountCard: React.FC<AccountCardProps> = ({ account, onSelect }) => {
  const theme = getWalletVisualTheme(account.id);
  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);

  return (
    <button
      type="button"
      onClick={onSelect}
      className="w-full min-h-[58px] px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-black/[0.02] active:bg-black/[0.04] transition-colors group"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center border ${theme.chipClass} shrink-0`}
        >
          <span className="material-symbols-rounded text-[18px]">{account.icon || 'credit_card'}</span>
        </div>
        <span className="text-[15px] font-medium tracking-tight text-[#1d1d1f] truncate">
          {account.name}
        </span>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <span className="text-[15px] font-semibold tracking-tight text-[#1d1d1f] tabular-nums">
          {formatCurrency(account.balance)}
        </span>
        <span className="material-symbols-rounded text-lg text-[#86868b] group-hover:translate-x-0.5 transition-transform">
          chevron_right
        </span>
      </div>
    </button>
  );
};