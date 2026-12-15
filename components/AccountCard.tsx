import React from 'react';
import { Account, AccountType } from '../types';

export interface WalletVisualTheme {
  accentHex: string;
  ribbonClass: string;
  chipClass: string;
  glowClass: string;
  progressClass: string;
  metallicBgClass: string;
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
        metallicBgClass: 'bg-gradient-to-br from-[#19459e] via-[#102d6e] to-[#091c47]',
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
        metallicBgClass: 'bg-gradient-to-br from-[#ad1a2b] via-[#83101e] to-[#560913]',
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
        metallicBgClass: 'bg-gradient-to-br from-[#473dc7] via-[#322c87] to-[#1e1b52]',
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
        metallicBgClass: 'bg-gradient-to-br from-[#be123c] via-[#881337] to-[#4c0519]',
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
        metallicBgClass: 'bg-gradient-to-br from-[#1d7041] via-[#13502d] to-[#0b341c]',
        subtitle: 'Chi tiêu trực tiếp',
        cardCode: 'CASH · VND',
      };
  }
};

interface AccountCardProps {
  account: Account;
  totalBalance: number;
  isPeeking?: boolean;
  isStacked?: boolean;
  onSelect: () => void;
}

export const AccountCard: React.FC<AccountCardProps> = ({
  account,
  totalBalance,
  isPeeking = false,
  isStacked = false,
  onSelect,
}) => {
  const theme = getWalletVisualTheme(account.id);
  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);

  const sharePercent =
    totalBalance > 0
      ? Math.max(0, Math.min(100, Math.round((Math.max(0, account.balance) / totalBalance) * 100)))
      : 0;
  const barWidth = account.balance > 0 ? Math.max(sharePercent, 3) : 0;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`relative w-full h-[156px] rounded-[24px] ${theme.metallicBgClass} border border-white/20 ${
        isStacked
          ? 'shadow-[0_-4px_14px_rgba(0,0,0,0.16),0_10px_22px_rgba(0,0,0,0.12)]'
          : 'shadow-[0_10px_24px_rgba(0,0,0,0.10)] hover:shadow-[0_14px_28px_rgba(0,0,0,0.14)]'
      } active:scale-[0.985] transition-shadow duration-200 overflow-hidden text-left px-5 py-4 flex flex-col justify-between group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0071e3]`}
    >
      {/* Brushed Metallic Specular Sheen & Top Anodized Rim */}
      <div className="absolute top-0 inset-x-0 h-[1px] bg-gradient-to-r from-white/10 via-white/45 to-white/10 pointer-events-none" />
      <div className="absolute inset-0 bg-gradient-to-tr from-white/[0.02] via-white/[0.11] to-transparent pointer-events-none" />

      {/* Top Row: Exposed 56px Apple Wallet Strip */}
      <div className="relative z-10 flex items-center justify-between gap-2 w-full min-h-[30px]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-[10px] bg-white/15 border border-white/20 backdrop-blur-md flex items-center justify-center text-white shrink-0">
            <span className="material-symbols-rounded text-[18px]">{account.icon || 'credit_card'}</span>
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-white truncate">
            {account.name}
          </span>
        </div>

        {isPeeking ? (
          <span className="text-[14px] font-semibold text-white/95 tabular-nums whitespace-nowrap shrink-0">
            {formatCurrency(account.balance)}
          </span>
        ) : (
          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-white/80 group-hover:text-white transition-colors shrink-0 whitespace-nowrap">
            <span>Chi tiết</span>
            <span className="material-symbols-rounded text-[16px] group-hover:translate-x-0.5 transition-transform">
              chevron_right
            </span>
          </span>
        )}
      </div>

      {/* Middle Balance Hero */}
      <div className="relative z-10 min-w-0">
        <p className="text-[26px] sm:text-[28px] leading-tight font-bold tracking-[-0.03em] text-white tabular-nums truncate">
          {formatCurrency(account.balance)}
        </p>
      </div>

      {/* Bottom Slim Asset Share Hairline Bar */}
      <div className="relative z-10 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-medium text-white/75">Tỉ trọng tài sản</span>
          <span className="font-semibold text-white/95 tabular-nums">{sharePercent}%</span>
        </div>
        <div className="h-[3px] w-full rounded-full bg-white/20 overflow-hidden">
          <div
            className="h-full rounded-full bg-white/90 transition-all duration-300"
            style={{ width: `${barWidth}%` }}
          />
        </div>
      </div>
    </button>
  );
};