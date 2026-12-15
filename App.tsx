import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { AccountType, Account, Transaction, SplitType, TransactionType, ShopProduct, ShopOrder } from './types';
import { INITIAL_ACCOUNTS, SPLIT_OPTIONS, MEO_NAME } from './constants';
import { AccountCard, getWalletVisualTheme } from './components/AccountCard';
import { WalletDetailModal } from './components/WalletDetailModal';
import { BillGenerator } from './components/BillGenerator';
import { MonthlyStats } from './components/MonthlyStats';
import { QRScannerModal } from './components/QRScannerModal';
import { ApplePayModal } from './components/ApplePayModal';
import { BackupRestoreModal } from './components/BackupRestoreModal';
import { PinLockScreen } from './components/PinLockScreen';
import {
  checkBiometricSupport,
  clearBiometricEnrollment,
  enrollBiometric,
  isBiometricEnrolled,
} from './utils/biometricAuth';
import * as supabaseService from './services/supabaseService';
import { supabase } from './supabaseClient';
import { motion, AnimatePresence } from 'motion/react';
import DatePicker from 'react-datepicker';
import { vi } from 'date-fns/locale';

const formatShortWeekday = (nameOfDay: string) => {
    const name = nameOfDay.toLowerCase();
    if (name.includes('cn') || name.includes('chủ nhật') || name.includes('chủ')) return 'CN';
    if (name.includes('hai') || name.includes('2')) return 'T2';
    if (name.includes('ba') || name.includes('3')) return 'T3';
    if (name.includes('tư') || name.includes('4')) return 'T4';
    if (name.includes('năm') || name.includes('5')) return 'T5';
    if (name.includes('sáu') || name.includes('6')) return 'T6';
    if (name.includes('bảy') || name.includes('7')) return 'T7';
    return name.substring(0, 2).toUpperCase();
};

const DatePickerTriggerButton = React.forwardRef<
  HTMLButtonElement,
  { value?: string; onClick?: () => void; placeholder?: string; className?: string }
>(({ value, onClick, placeholder, className }, ref) => (
  <button
    type="button"
    ref={ref}
    onClick={onClick}
    className={className}
  >
    {value || placeholder}
  </button>
));

export default function App() {
  // State
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [isPinUnlocked, setIsPinUnlocked] = useState(false);
  const [showPinSettings, setShowPinSettings] = useState(false);
  const [showChangePinModal, setShowChangePinModal] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState<boolean>(() => isBiometricEnrolled());
  const [biometricSupport, setBiometricSupport] = useState<{ supported: boolean; reason?: string }>({ supported: false });
  const [isTogglingBiometric, setIsTogglingBiometric] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const [isRetryingSync, setIsRetryingSync] = useState(false);

  // Active Tab - 3 tabs: Home, History, Shop
  const [activeTab, setActiveTab] = useState<'home' | 'history' | 'shop'>('home');
  const [historyFilter, setHistoryFilter] = useState<'MEO' | 'ME' | 'BILL'>('MEO');
  const [historySearch, setHistorySearch] = useState('');
  const [historyWalletFilter, setHistoryWalletFilter] = useState<'ALL' | AccountType>('ALL');
  const [historyDatePreset, setHistoryDatePreset] = useState<'ALL' | 'TODAY' | '7D' | 'MONTH' | 'CUSTOM'>('ALL');
  const [historyStartDate, setHistoryStartDate] = useState<Date | null>(null);
  const [historyEndDate, setHistoryEndDate] = useState<Date | null>(null);
  
  const [showBill, setShowBill] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showQRScanner, setShowQRScanner] = useState(false);
  const [showApplePayGuide, setShowApplePayGuide] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);

  // Less-is-more UI Sheet & Progressive Disclosure States
  const [inspectingWalletId, setInspectingWalletId] = useState<AccountType | null>(null);
  const [isWalletDeckExpanded, setIsWalletDeckExpanded] = useState(false);
  const [showQuickAddSheet, setShowQuickAddSheet] = useState(false);
  const [showUtilitiesMenu, setShowUtilitiesMenu] = useState(false);
  const [showHistoryFilters, setShowHistoryFilters] = useState(false);
  const [showShopFinanceForm, setShowShopFinanceForm] = useState(false);
  const [showShopInventoryForm, setShowShopInventoryForm] = useState(false);

  // Unified Apple Toast & Confirm Sheet State (replaces browser alert/confirm)
  const [toast, setToast] = useState<{ id: number; message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    destructive?: boolean;
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now();
    setToast({ id, message, type });
    setTimeout(() => {
      setToast(prev => (prev?.id === id ? null : prev));
    }, 3200);
  };
  
  // Delete Confirmation State
  const [deletingTx, setDeletingTx] = useState<Transaction | null>(null);

  // Edit Transaction State
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDate, setEditDate] = useState<Date>(new Date());
  const [editAccountId, setEditAccountId] = useState<AccountType>(AccountType.MB);
  const [editSplitType, setEditSplitType] = useState<SplitType>(SplitType.SHARED);

  // State for viewing history bill
  const [viewingBill, setViewingBill] = useState<{
      transactions: Transaction[],
      date: string,
      totalPaid: number
  } | null>(null);

  // Quick Add State (Home)
  const [qaType, setQaType] = useState<TransactionType.EXPENSE | TransactionType.INCOME>(TransactionType.EXPENSE);
  const [qaAmount, setQaAmount] = useState('');
  const [qaDesc, setQaDesc] = useState('');
  const [qaAccount, setQaAccount] = useState<AccountType>(AccountType.MB);
  const [qaSplit, setQaSplit] = useState<SplitType>(SplitType.SHARED);
  const [qaDate, setQaDate] = useState<Date>(new Date());

  // Transfer State
  const [transferAmount, setTransferAmount] = useState('');
  const [transferFrom, setTransferFrom] = useState<AccountType>(AccountType.MB);
  const [transferTo, setTransferTo] = useState<AccountType>(AccountType.CASH);
  const [isSubmittingTx, setIsSubmittingTx] = useState(false);

  // Shop State
  const [activeShop] = useState<string>('elank');
  const [shopView, setShopView] = useState<'finance' | 'orders' | 'inventory'>('finance');

  const [products, setProducts] = useState<any[]>([]);
  const [combos, setCombos] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [shopFinances, setShopFinances] = useState<any[]>([]);
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [editProdForm, setEditProdForm] = useState({ name: '', originalPrice: '', sellingPrice: '', stock: '' });

  const [invForm, setInvForm] = useState({ name: '', originalPrice: '', sellingPrice: '', stock: '1', date: new Date(), accountId: AccountType.MB });
  const [ordForm, setOrdForm] = useState({ channel: 'Shopee', name: '', phone: '', address: '', productId: '', qty: '1', deposit: '', depositAccountId: AccountType.MB, shipping: '', voucher: '', paymentFee: '', status: 'Chưa Gửi Hàng', paymentMethod: 'Đang Thanh Toán' });
  const [ordItems, setOrdItems] = useState<{productId: string, qty: string, price?: string, comboId?: string, isCombo?: boolean}[]>([
    { productId: '', qty: '1', price: '' }
  ]);
  const [finForm, setFinForm] = useState({ type: 'INCOME', amount: '', desc: '', category: 'Khác', date: new Date(), accountId: AccountType.MB });
  
  const [orderTab, setOrderTab] = useState<'list' | 'create'>('list');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatusFilter, setOrderStatusFilter] = useState<string>('ALL');
  const [shopFinanceLimit, setShopFinanceLimit] = useState<number>(20);

  const BASE_FEE = 0;

  const CACHE_STORAGE_KEY = 'meo_finance_cache_v1';

  const loadDataFromServer = useCallback(async (isCancelled?: () => boolean) => {
    const supabaseUrl = (supabase as any).supabaseUrl;
    if (supabaseUrl && supabaseUrl.includes('your-project')) {
      setConfigError("Vui lòng cấu hình Supabase URL và Key trong file supabaseClient.ts hoặc biến môi trường.");
      setIsLoading(false);
      return;
    }

    const withRetry = async <T,>(fn: () => Promise<T>, attempts = 3): Promise<T> => {
      let lastError: any;
      for (let i = 0; i < attempts; i++) {
        if (isCancelled?.()) throw new Error('CANCELLED');
        try {
          return await fn();
        } catch (err: any) {
          lastError = err;
          if (i < attempts - 1) {
            await new Promise(resolve => setTimeout(resolve, 400 * (i + 1)));
          }
        }
      }
      throw lastError;
    };

    try {
      const [fetchedAccountsRaw, fetchedTransactions, fetchedShopProducts, fetchedShopCombos, fetchedShopOrders, fetchedShopFinances] = await withRetry(() =>
        Promise.all([
          supabaseService.getAccounts(),
          supabaseService.getTransactions(),
          supabaseService.getShopProducts(),
          supabaseService.getShopCombos(activeShop).catch(() => []),
          supabaseService.getShopOrders(),
          supabaseService.getShopFinances()
        ])
      );

      if (isCancelled?.()) return;

      let fetchedAccounts = fetchedAccountsRaw;
      if (fetchedAccounts.length === 0) {
        await supabaseService.seedAccountsIfEmpty(INITIAL_ACCOUNTS);
        fetchedAccounts = await supabaseService.getAccounts();
      }

      if (isCancelled?.()) return;

      const cleanAccounts = fetchedAccounts.filter(a => a.id !== AccountType.TET_SAVING);
      setAccounts(cleanAccounts);
      setTransactions(fetchedTransactions);
      setProducts(fetchedShopProducts);
      setCombos(fetchedShopCombos);
      setOrders(fetchedShopOrders);
      setShopFinances(fetchedShopFinances);
      setConfigError(null);
      setOfflineNotice(null);

      try {
        localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify({
          savedAt: new Date().toISOString(),
          accounts: cleanAccounts,
          transactions: fetchedTransactions,
          products: fetchedShopProducts,
          combos: fetchedShopCombos,
          orders: fetchedShopOrders,
          shopFinances: fetchedShopFinances
        }));
      } catch {
        // ignore storage quota errors
      }
    } catch (error: any) {
      if (error?.message === 'CANCELLED' || isCancelled?.()) return;
      console.warn("Supabase fetch unavailable, falling back to local cache:", error?.message || error);

      // Hydrate from local cache or latest backup so the app stays usable instead of bricking on transient network failure
      let hydrated = false;
      try {
        const cachedRaw = localStorage.getItem(CACHE_STORAGE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (Array.isArray(cached.accounts)) {
            setAccounts(cached.accounts.filter((a: Account) => a.id !== AccountType.TET_SAVING));
            setTransactions(Array.isArray(cached.transactions) ? cached.transactions : []);
            setProducts(Array.isArray(cached.products) ? cached.products : []);
            setCombos(Array.isArray(cached.combos) ? cached.combos : []);
            setOrders(Array.isArray(cached.orders) ? cached.orders : []);
            setShopFinances(Array.isArray(cached.shopFinances) ? cached.shopFinances : []);
            hydrated = true;
          }
        } else {
          const backupRaw = localStorage.getItem('meo_finance_latest_backup');
          if (backupRaw) {
            const parsed = JSON.parse(backupRaw);
            if (parsed?.data) {
              setAccounts((parsed.data.accounts || INITIAL_ACCOUNTS).filter((a: Account) => a.id !== AccountType.TET_SAVING));
              setTransactions(parsed.data.transactions || []);
              setProducts(parsed.data.products || []);
              setCombos(parsed.data.combos || []);
              setOrders(parsed.data.orders || []);
              setShopFinances(parsed.data.shopFinances || []);
              hydrated = true;
            }
          }
        }
      } catch {
        // ignore corrupted cache
      }

      if (!hydrated) {
        setAccounts(INITIAL_ACCOUNTS.filter(a => a.id !== AccountType.TET_SAVING));
      }

      setConfigError(null);
      setOfflineNotice(
        hydrated
          ? 'Không thể đồng bộ máy chủ — đang hiển thị dữ liệu đã lưu trên máy.'
          : 'Không thể kết nối máy chủ Supabase. Kiểm tra kết nối mạng và thử lại.'
      );
    } finally {
      if (!isCancelled?.()) {
        setIsLoading(false);
        setIsRetryingSync(false);
      }
    }
  }, [activeShop]);

  // Initial Data Fetching (runs strictly after 4-digit PIN unlock)
  useEffect(() => {
    if (!isPinUnlocked) return;
    let cancelled = false;
    setIsLoading(true);
    loadDataFromServer(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [isPinUnlocked, loadDataFromServer]);

  useEffect(() => {
    if (!showPinSettings) return;
    setBiometricEnabled(isBiometricEnrolled());
    let cancelled = false;
    checkBiometricSupport().then((res) => {
      if (!cancelled) setBiometricSupport(res);
    });
    return () => {
      cancelled = true;
    };
  }, [showPinSettings]);

  // Keep local offline cache synced whenever live data updates
  useEffect(() => {
    if (isLoading || offlineNotice || accounts.length === 0) return;
    try {
      localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify({
        savedAt: new Date().toISOString(),
        accounts,
        transactions,
        products,
        combos,
        orders,
        shopFinances
      }));
    } catch {
      // ignore storage quota errors
    }
  }, [isLoading, offlineNotice, accounts, transactions, products, combos, orders, shopFinances]);

  // Handle incoming Apple Shortcuts / Apple Pay Automation URL params
  // Format: ?amount=50000&desc=Highlands%20Coffee&wallet=TCB
  useEffect(() => {
    try {
      const search = window.location.search;
      if (!search) return;
      const params = new URLSearchParams(search);
      const amountParam = params.get('amount') || params.get('am');
      const descParam = params.get('desc') || params.get('merchant') || params.get('tn');
      const walletParam = (params.get('wallet') || params.get('bank') || '').toUpperCase();

      if (amountParam) {
        const raw = amountParam.replace(/\D/g, '');
        if (raw) {
          setQaAmount(formatNumberInput(raw));
        }
      }
      if (descParam) {
        setQaDesc(decodeURIComponent(descParam));
      }
      if (walletParam === 'TCB' || walletParam === 'TECHCOMBANK') {
        setQaAccount(AccountType.TCB);
      } else if (walletParam === 'MB' || walletParam === 'MBBANK') {
        setQaAccount(AccountType.MB);
      }

      if (amountParam || descParam) {
        setActiveTab('home');
        setShowQuickAddSheet(true);
        // Clean URL params cleanly without reloading
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch (e) {
      console.warn('Error reading URL params:', e);
    }
  }, []);

  // Listen for PWA update events without blocking browser confirm()
  useEffect(() => {
    const handlePwaUpdate = (ev: Event) => {
      const customEv = ev as CustomEvent<{ updateSW?: (reloadPage?: boolean) => Promise<void> }>;
      setConfirmDialog({
        title: 'Có phiên bản mới',
        message: 'Ứng dụng vừa có bản cập nhật mới. Tải lại ngay để sử dụng các cải tiến mới nhất?',
        confirmLabel: 'Cập nhật ngay',
        onConfirm: async () => {
          setConfirmDialog(null);
          await customEv.detail?.updateSW?.(true);
        }
      });
    };
    window.addEventListener('pwa-update-available', handlePwaUpdate);
    return () => window.removeEventListener('pwa-update-available', handlePwaUpdate);
  }, []);

  // Derived Values
  const totalBalance = accounts
    .filter(a => a.id !== AccountType.TET_SAVING)
    .reduce((acc, curr) => acc + curr.balance, 0);
  
  const transactionDebt = transactions
    .filter(t => !t.isSettled && t.type !== TransactionType.TRANSFER && t.type !== TransactionType.SETTLEMENT)
    .reduce((sum, t) => {
      if (t.type === TransactionType.EXPENSE) {
          if (t.splitType === SplitType.MEO_ONLY) return sum + t.amount;
          if (t.splitType === SplitType.SHARED) return sum + (t.amount / 2);
          if (t.splitType === SplitType.MEO_PAID) return sum - t.amount;
      }
      if (t.type === TransactionType.INCOME && t.splitType === SplitType.MEO_PAID) {
          return sum - t.amount;
      }
      return sum;
    }, 0);
  
  const meoDebt = transactionDebt - BASE_FEE;
  const isCredit = meoDebt < 0;
  const inspectingWallet = useMemo(
    () => (inspectingWalletId ? accounts.find((a) => a.id === inspectingWalletId) || null : null),
    [accounts, inspectingWalletId]
  );

  // Helpers
  const formatNumberInput = (value: string) => {
    const raw = value.replace(/\D/g, '');
    if (!raw) return '';
    return new Intl.NumberFormat('vi-VN').format(parseInt(raw, 10));
  };

  const parseSmartAmount = (val: string): number => {
    let clean = val.replace(/\./g, '').replace(/,/g, '').replace(/\D/g, ''); 
    if (!clean) return 0;
    let num = parseInt(clean, 10);
    if (num > 0 && num < 1000) {
        return num * 1000;
    }
    return num;
  };

  // Smart Amount Suggestions generator
  // Ví dụ: nhập 1 -> 1.000, 10.000, 100.000, 1.000.000
  // nhập 10 -> 10.000, 100.000, 1.000.000, 10.000.000
  const getAmountSuggestions = (val: string): number[] => {
    const raw = val.replace(/\D/g, '');
    if (!raw) {
      return [20000, 50000, 100000, 200000, 500000];
    }
    const n = parseInt(raw, 10);
    if (isNaN(n) || n <= 0) return [];

    const list: number[] = [];
    if (n < 1000) {
      list.push(n * 1000);
      list.push(n * 10000);
      list.push(n * 100000);
      if (n * 1000000 <= 100000000) {
        list.push(n * 1000000);
      }
    } else if (n < 100000) {
      list.push(n);
      list.push(n * 10);
      list.push(n * 100);
    } else {
      list.push(n);
    }
    return Array.from(new Set(list)).filter(v => v <= 1000000000);
  };

  const normalizeViText = (text: string) =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();

  // Smart Description Suggestions learned from frequent & recent transaction history
  const baseDescriptionSuggestions = useMemo(() => {
    const now = Date.now();
    const map = new Map<string, { label: string; score: number; lastTs: number }>();

    transactions.forEach((t) => {
      if (t.type !== qaType) return;
      if (t.splitType === SplitType.MEO_PAID) return;
      const clean = (t.description || '').trim().replace(/\s+/g, ' ');
      if (!clean || clean.length > 42) return;

      const lower = clean.toLowerCase();
      if (
        lower.startsWith('mèo chuyển') ||
        lower.startsWith('chốt sổ') ||
        lower.startsWith('nạp quỹ') ||
        lower.startsWith('quyết toán')
      ) {
        return;
      }

      const ts = new Date(t.date).getTime() || 0;
      const ageDays = Math.max(0, (now - ts) / 86400000);
      const recencyWeight = ageDays <= 7 ? 2.4 : ageDays <= 30 ? 1.6 : 1.0;

      const existing = map.get(lower);
      if (existing) {
        existing.score += recencyWeight;
        if (ts >= existing.lastTs) {
          existing.lastTs = ts;
          existing.label = clean;
        }
      } else {
        map.set(lower, { label: clean, score: recencyWeight, lastTs: ts });
      }
    });

    const ranked = Array.from(map.values())
      .sort((a, b) => b.score - a.score || b.lastTs - a.lastTs)
      .map((item) => item.label);

    if (ranked.length < 3) {
      const defaults =
        qaType === TransactionType.INCOME
          ? ['Lương', 'Thưởng', 'Doanh thu shop', 'Hoàn tiền']
          : ['Cà phê', 'Ăn sáng', 'Ăn trưa', 'Đi chợ', 'Đổ xăng'];
      defaults.forEach((def) => {
        if (!ranked.some((r) => r.toLowerCase() === def.toLowerCase())) {
          ranked.push(def);
        }
      });
    }

    return ranked.slice(0, 10);
  }, [transactions, qaType]);

  const visibleDescriptionSuggestions = useMemo(() => {
    const query = normalizeViText(qaDesc);
    if (!query) return baseDescriptionSuggestions;

    const exactOrPrefix: string[] = [];
    const contains: string[] = [];
    const others: string[] = [];

    baseDescriptionSuggestions.forEach((label) => {
      const normLabel = normalizeViText(label);
      if (normLabel.startsWith(query)) {
        exactOrPrefix.push(label);
      } else if (normLabel.includes(query)) {
        contains.push(label);
      } else {
        others.push(label);
      }
    });

    return [...exactOrPrefix, ...contains, ...others];
  }, [baseDescriptionSuggestions, qaDesc]);

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
  };

  const formatCompactSuggestion = (amount: number) => {
    if (amount >= 1000000) {
      return `${(amount / 1000000).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}tr`;
    }
    if (amount >= 1000) {
      return `${(amount / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}k`;
    }
    return `${amount}đ`;
  };

  const groupTransactionsByDate = (txs: Transaction[]) => {
      const groups: { [key: string]: Transaction[] } = {};
      txs.forEach(tx => {
          const date = new Date(tx.date);
          const today = new Date();
          const yesterday = new Date();
          yesterday.setDate(yesterday.getDate() - 1);

          let key = date.toLocaleDateString('vi-VN');
          if (date.toDateString() === today.toDateString()) key = 'Hôm nay';
          else if (date.toDateString() === yesterday.toDateString()) key = 'Hôm qua';
          
          if (!groups[key]) groups[key] = [];
          groups[key].push(tx);
      });
      return groups;
  };

  // Logic Handlers
  const handleUpdateBalance = async (id: string, newBalance: number) => {
    try {
        await supabaseService.updateAccountBalance(id, newBalance);
        setAccounts(prev => prev.map(acc => acc.id === id ? { ...acc, balance: newBalance } : acc));
        showToast('Đã cập nhật số dư ví', 'success');
    } catch (error) {
        console.error("Error updating balance", error);
        showToast('Có lỗi khi cập nhật số dư!', 'error');
    }
  };

  const isLockedBySettlement = (tx: Transaction) =>
    Boolean(tx.isSettled && tx.settlementId && tx.type !== TransactionType.SETTLEMENT);

  const handleDeleteTransaction = (id: string) => {
    const tx = transactions.find(t => t.id === id);
    if (!tx) return;

    if (isLockedBySettlement(tx)) {
        showToast('Giao dịch này đã quyết toán. Vui lòng xoá Hoá đơn thanh toán trước.', 'error');
        return;
    }

    setDeletingTx(tx);
  };

  const confirmDelete = async () => {
    if (!deletingTx || isSubmittingTx) return;
    setIsSubmittingTx(true);
    const { id, amount, accountId, toAccountId, type, splitType } = deletingTx;

    const updates: { id: string, amount: number }[] = [];
    const getAccountBalance = (accId: string) => accounts.find(a => a.id === accId)?.balance || 0;

    if (type === TransactionType.TRANSFER && toAccountId) {
        updates.push({ id: accountId, amount: getAccountBalance(accountId) + amount });
        updates.push({ id: toAccountId, amount: getAccountBalance(toAccountId) - amount });
    } else {
        let newBalance = getAccountBalance(accountId);
        if (type === TransactionType.INCOME || type === TransactionType.SETTLEMENT) {
            newBalance -= amount;
        } else if (type === TransactionType.EXPENSE) {
             if (splitType !== SplitType.MEO_PAID) {
                 newBalance += amount;
             }
        }
        updates.push({ id: accountId, amount: newBalance });
    }

    try {
        for (const update of updates) {
            await supabaseService.updateAccountBalance(update.id, update.amount);
        }
        await supabaseService.deleteTransaction(id);

        if (type === TransactionType.SETTLEMENT) {
            await supabaseService.updateTransactionsAsUnsettled(id);
            setTransactions(prev => prev.map(t => {
                if (t.settlementId === id) {
                    return { ...t, isSettled: false, settlementId: undefined };
                }
                return t;
            }).filter(t => t.id !== id));
        } else {
            setTransactions(prev => prev.filter(t => t.id !== id));
        }

        setAccounts(prev => prev.map(acc => {
            const update = updates.find(u => u.id === acc.id);
            return update ? { ...acc, balance: update.amount } : acc;
        }));
        showToast('Đã xoá giao dịch và hoàn lại số dư', 'success');
    } catch (error) {
        console.error("Error deleting transaction", error);
        showToast('Có lỗi khi xoá giao dịch!', 'error');
    } finally {
        setIsSubmittingTx(false);
    }
    setDeletingTx(null);
  };

  const handleEditTransaction = (tx: Transaction) => {
    if (isLockedBySettlement(tx)) {
      showToast('Giao dịch này đã quyết toán — hãy xoá Hoá đơn thanh toán trước nếu cần sửa.', 'error');
      return;
    }
    setEditingTx(tx);
    setEditAmount(formatNumberInput(tx.amount.toString()));
    setEditDesc(tx.description);
    setEditDate(new Date(tx.date));
    setEditAccountId(tx.accountId as AccountType);
    setEditSplitType(tx.splitType);
  };

  const confirmEdit = async () => {
    if (!editingTx || isSubmittingTx) return;
    
    const newAmount = parseSmartAmount(editAmount);
    if (newAmount <= 0 || !editDesc.trim()) {
        showToast('Vui lòng nhập đầy đủ số tiền và nội dung hợp lệ!', 'error');
        return;
    }

    const { id, amount: oldAmount, accountId: oldAccountId, type, splitType: oldSplitType, isSettled } = editingTx;

    if (type === TransactionType.TRANSFER && newAmount !== oldAmount) {
        showToast('Không hỗ trợ sửa số tiền chuyển khoản. Hãy xoá và tạo lại.', 'error');
        return;
    }

    const nextAccountId = (type === TransactionType.TRANSFER || type === TransactionType.SETTLEMENT)
      ? oldAccountId
      : editAccountId;
    const nextSplitType = (type === TransactionType.EXPENSE && !isSettled)
      ? editSplitType
      : oldSplitType;

    const getWalletDelta = (txType: TransactionType, txSplit: SplitType, amt: number): number => {
      if (txType === TransactionType.INCOME || txType === TransactionType.SETTLEMENT) return amt;
      if (txType === TransactionType.EXPENSE) return txSplit === SplitType.MEO_PAID ? 0 : -amt;
      return 0;
    };

    const balanceDeltas = new Map<string, number>();
    if (type !== TransactionType.TRANSFER) {
      const oldDelta = getWalletDelta(type, oldSplitType, oldAmount);
      const newDelta = getWalletDelta(type, nextSplitType, newAmount);
      balanceDeltas.set(oldAccountId, (balanceDeltas.get(oldAccountId) || 0) - oldDelta);
      balanceDeltas.set(nextAccountId, (balanceDeltas.get(nextAccountId) || 0) + newDelta);
    }

    const getAccountBalance = (accId: string) => accounts.find(a => a.id === accId)?.balance || 0;
    const updates: { id: string; amount: number }[] = [];
    balanceDeltas.forEach((delta, accId) => {
      if (delta !== 0) {
        updates.push({ id: accId, amount: getAccountBalance(accId) + delta });
      }
    });

    const updatedTx: Transaction = {
        ...editingTx,
        amount: newAmount,
        description: editDesc.trim(),
        date: editDate.toISOString(),
        accountId: nextAccountId,
        splitType: nextSplitType
    };

    setIsSubmittingTx(true);
    try {
        for (const update of updates) {
            await supabaseService.updateAccountBalance(update.id, update.amount);
        }
        await supabaseService.updateTransaction(updatedTx);

        setTransactions(prev => prev.map(t => t.id === id ? updatedTx : t));
        if (updates.length > 0) {
            setAccounts(prev => prev.map(acc => {
                const update = updates.find(u => u.id === acc.id);
                return update ? { ...acc, balance: update.amount } : acc;
            }));
        }
        setEditingTx(null);
        showToast('Đã lưu thay đổi giao dịch', 'success');
    } catch (error) {
        console.error("Error updating transaction", error);
        showToast('Có lỗi khi cập nhật giao dịch!', 'error');
    } finally {
        setIsSubmittingTx(false);
    }
  };

  // Mèo nạp quỹ 300k với Confirm Sheet chuẩn Apple
  const handleMeoDeposit = () => {
    const AMOUNT = 300000;
    const mbAcc = accounts.find(a => a.id === AccountType.MB);
    if (!mbAcc) {
        showToast('Không tìm thấy ví MB Bank!', 'error');
        return;
    }

    setConfirmDialog({
      title: 'Nạp quỹ 300.000đ?',
      message: `Xác nhận ${MEO_NAME} nạp quỹ 300.000đ vào ví MB Bank.`,
      confirmLabel: 'Xác nhận nạp',
      onConfirm: async () => {
        if (isSubmittingTx) return;
        setIsSubmittingTx(true);
        const newTx: Transaction = {
          id: Date.now().toString(),
          date: new Date().toISOString(),
          description: 'Mèo đóng quỹ',
          amount: AMOUNT,
          accountId: AccountType.MB,
          splitType: SplitType.MEO_PAID,
          type: TransactionType.INCOME,
          isSettled: false
        };
        const newBalance = mbAcc.balance + AMOUNT;
        try {
          await Promise.all([
            supabaseService.addTransaction(newTx),
            supabaseService.updateAccountBalance(AccountType.MB, newBalance)
          ]);
          setTransactions(prev => [newTx, ...prev]);
          setAccounts(prev => prev.map(a => a.id === AccountType.MB ? { ...a, balance: newBalance } : a));
          setConfirmDialog(null);
          showToast('Đã nạp 300.000đ vào MB Bank', 'success');
        } catch (e) {
          console.error('Lỗi nạp quỹ', e);
          setConfirmDialog(null);
          showToast('Lỗi kết nối khi nạp quỹ.', 'error');
        } finally {
          setIsSubmittingTx(false);
        }
      }
    });
  };

  const handleQuickAdd = async () => {
    if (isSubmittingTx) return;
    const trimmedDesc = qaDesc.trim();
    if (!trimmedDesc || !qaAmount) return;

    const amountVal = parseSmartAmount(qaAmount);
    if (amountVal <= 0) return;

    const currentAcc = accounts.find(a => a.id === qaAccount);
    if (!currentAcc) return;

    const newTx: Transaction = {
        id: Date.now().toString(),
        date: qaDate.toISOString(),
        description: trimmedDesc,
        amount: amountVal,
        accountId: qaAccount,
        splitType: qaType === TransactionType.INCOME ? SplitType.ME_ONLY : qaSplit,
        type: qaType,
        isSettled: qaType === TransactionType.INCOME ? true : false
    };

    let newBalance = currentAcc.balance;
    if (qaType === TransactionType.INCOME) {
        newBalance += amountVal;
    } else {
        if (qaSplit !== SplitType.MEO_PAID) {
             newBalance -= amountVal;
        }
    }

    setIsSubmittingTx(true);
    try {
        const promises: Promise<any>[] = [supabaseService.addTransaction(newTx)];
        if (newBalance !== currentAcc.balance) {
            promises.push(supabaseService.updateAccountBalance(qaAccount, newBalance));
        }

        await Promise.all(promises);

        setTransactions(prev => [newTx, ...prev]);
        setAccounts(prev => prev.map(acc => 
            acc.id === qaAccount ? { ...acc, balance: newBalance } : acc
        ));

        setQaDesc('');
        setQaAmount('');
        setQaSplit(SplitType.SHARED);
        setQaDate(new Date());
        setShowQuickAddSheet(false);
        showToast(qaType === TransactionType.INCOME ? 'Đã lưu khoản thu nhập' : 'Đã lưu giao dịch chi tiêu', 'success');
    } catch (error) {
        console.error("Error adding transaction", error);
        showToast('Lỗi kết nối. Vui lòng thử lại.', 'error');
    } finally {
        setIsSubmittingTx(false);
    }
  };

  // Standardized internal transfer without TET_SAVING
  const handleTransfer = async () => {
    if (isSubmittingTx) return;
    const amountVal = parseSmartAmount(transferAmount);
    if (amountVal <= 0) return;
    if (transferFrom === transferTo) return;

    const fromAcc = accounts.find(a => a.id === transferFrom);
    const toAcc = accounts.find(a => a.id === transferTo);
    if (!fromAcc || !toAcc) return;

    const newTx: Transaction = {
      id: Date.now().toString(),
      date: new Date().toISOString(),
      description: `Chuyển tiền: ${fromAcc.name} → ${toAcc.name}`,
      amount: amountVal,
      accountId: transferFrom,
      toAccountId: transferTo,
      splitType: SplitType.ME_ONLY,
      type: TransactionType.TRANSFER,
      isSettled: true
    };

    const newFromBalance = fromAcc.balance - amountVal;
    const newToBalance = toAcc.balance + amountVal;

    setIsSubmittingTx(true);
    try {
        await Promise.all([
            supabaseService.addTransaction(newTx),
            supabaseService.updateAccountBalance(transferFrom, newFromBalance),
            supabaseService.updateAccountBalance(transferTo, newToBalance)
        ]);

        setTransactions(prev => [newTx, ...prev]);
        setAccounts(prev => prev.map(acc => {
            if (acc.id === transferFrom) return { ...acc, balance: newFromBalance };
            if (acc.id === transferTo) return { ...acc, balance: newToBalance };
            return acc;
        }));

        setTransferAmount('');
        setShowTransfer(false);
        showToast('Đã chuyển tiền nội bộ giữa 2 ví', 'success');
    } catch (error) {
        console.error("Error transferring", error);
        showToast('Lỗi chuyển tiền.', 'error');
    } finally {
        setIsSubmittingTx(false);
    }
  };

  const handleLogQRTransfer = async (data: {
    amount: number;
    description: string;
    account: AccountType;
    splitType?: SplitType;
    date?: Date;
  }) => {
    try {
      const safeDate = data.date instanceof Date ? data.date : new Date();
      const safeSplit = data.splitType || SplitType.ME_ONLY;
      const newTx: Transaction = {
        id: 'qr-' + Date.now().toString(),
        date: safeDate.toISOString(),
        description: data.description,
        amount: data.amount,
        accountId: data.account,
        splitType: safeSplit,
        type: TransactionType.EXPENSE,
        isSettled: false
      };
      await supabaseService.addTransaction(newTx);
      const targetAcc = accounts.find(a => a.id === data.account);
      if (targetAcc) {
        let newBal = targetAcc.balance;
        if (safeSplit !== SplitType.MEO_PAID) {
          newBal -= data.amount;
        }
        await supabaseService.updateAccountBalance(data.account, newBal);
        setAccounts(prev => prev.map(a => a.id === data.account ? { ...a, balance: newBal } : a));
      }
      setTransactions(prev => [newTx, ...prev]);
      showToast('Đã ghi nhận giao dịch QR vào sổ', 'success');
    } catch (err) {
      console.error("Error logging QR transfer:", err);
      showToast('Không thể ghi nhận giao dịch QR.', 'error');
    }
  };

  const handleSettleDebts = async (
    txIds: string[], 
    finalPayment: number, 
    surplus: number, 
    targetAccount: AccountType = AccountType.MB
  ) => {
    const settlementId = 'settle-' + Date.now().toString();
    const newTransactions: Transaction[] = [];
    const accountName = targetAccount === AccountType.TCB ? 'Techcombank' : 'MB Bank';

    if (finalPayment > 0) {
        newTransactions.push({
            id: settlementId,
            date: new Date().toISOString(),
            description: `Mèo thanh toán nợ (${accountName})`,
            amount: finalPayment,
            accountId: targetAccount,
            splitType: SplitType.MEO_PAID, 
            type: TransactionType.SETTLEMENT,
            isSettled: true
        });
    }

    if (surplus !== 0) {
        newTransactions.push({
            id: 'surplus-' + Date.now().toString(),
            date: new Date().toISOString(),
            description: surplus > 0 ? `Dư kỳ trước (Kết chuyển ${accountName})` : 'Nợ cũ kỳ trước (Chưa trả hết)',
            amount: Math.abs(surplus),
            accountId: targetAccount,
            splitType: surplus > 0 ? SplitType.MEO_PAID : SplitType.MEO_ONLY, 
            type: TransactionType.EXPENSE,
            isSettled: false
        });
    }

    try {
        const promises = [];
        for (const tx of newTransactions) {
            promises.push(supabaseService.addTransaction(tx));
        }
        if (txIds.length > 0) {
            promises.push(supabaseService.updateTransactionsAsSettled(txIds, settlementId));
        }
        if (finalPayment > 0) {
            const acc = accounts.find(a => a.id === targetAccount);
            if (acc) {
                promises.push(supabaseService.updateAccountBalance(targetAccount, acc.balance + finalPayment));
            }
        }

        await Promise.all(promises);

        setAccounts(prev => prev.map(acc => 
            acc.id === targetAccount && finalPayment > 0
                ? { ...acc, balance: acc.balance + finalPayment } 
                : acc
        ));

        setTransactions(prev => {
            const updated = prev.map(t => {
                if (txIds.includes(t.id)) {
                    return { ...t, isSettled: true, settlementId: settlementId };
                }
                return t;
            });
            return [...newTransactions, ...updated];
        });

        setShowBill(false);
        showToast('Đã quyết toán hoá đơn thành công', 'success');
    } catch (error) {
        console.error("Error settling debts", error);
        showToast('Lỗi khi quyết toán.', 'error');
    }
  };

  const handleViewBill = (settlementTx: Transaction) => {
    const billTransactions = transactions.filter(t => t.settlementId === settlementTx.id);
    setViewingBill({
        transactions: billTransactions,
        date: settlementTx.date,
        totalPaid: settlementTx.amount
    });
  };

  // Auto-backup snapshot to localStorage on data change (Zero data loss guarantee)
  useEffect(() => {
    if (accounts.length > 0 && (transactions.length > 0 || shopFinances.length > 0 || orders.length > 0 || products.length > 0)) {
      try {
        const snapshot = {
          version: '1.0',
          appName: 'Me & Mèo Finance',
          exportedAt: new Date().toISOString(),
          summary: {
            totalAccounts: accounts.length,
            totalTransactions: transactions.length,
            totalBalance: totalBalance,
            totalProducts: products.length,
            totalCombos: combos.length,
            totalOrders: orders.length,
            totalFinances: shopFinances.length
          },
          data: {
            accounts,
            transactions,
            products,
            combos,
            orders,
            shopFinances
          }
        };
        localStorage.setItem('meo_finance_latest_backup', JSON.stringify(snapshot));
        localStorage.setItem('meo_finance_latest_backup_time', new Date().toISOString());
      } catch (e) {
        // Ignore quota limits
      }
    }
  }, [accounts, transactions, products, combos, orders, shopFinances, totalBalance]);

  // Handle Restore Data from JSON Backup
  const handleRestoreData = async (restoredData: {
    accounts: Account[];
    transactions: Transaction[];
    products: ShopProduct[];
    combos: any[];
    orders: ShopOrder[];
    shopFinances: any[];
  }, mode: 'replace' | 'merge') => {
    try {
      await supabaseService.restoreBackupToDatabase(restoredData, mode);

      if (mode === 'replace') {
        const cleanAccounts = (restoredData.accounts || []).filter(a => a.id !== AccountType.TET_SAVING);
        if (cleanAccounts.length > 0) {
          setAccounts(cleanAccounts);
        }
        setTransactions(restoredData.transactions || []);
        setProducts(restoredData.products || []);
        setCombos(restoredData.combos || []);
        setOrders(restoredData.orders || []);
        setShopFinances(restoredData.shopFinances || []);
      } else {
        // Merge mode: Add records that don't exist yet
        const existingTxIds = new Set(transactions.map(t => t.id));
        const newTxs = (restoredData.transactions || []).filter(t => !existingTxIds.has(t.id));
        setTransactions(prev => [...newTxs, ...prev]);

        const existingProductIds = new Set(products.map(p => p.id));
        const newProducts = (restoredData.products || []).filter(p => !existingProductIds.has(p.id));
        setProducts(prev => [...prev, ...newProducts]);

        const existingOrderIds = new Set(orders.map(o => o.id));
        const newOrders = (restoredData.orders || []).filter(o => !existingOrderIds.has(o.id));
        setOrders(prev => [...newOrders, ...prev]);

        const existingFinanceIds = new Set(shopFinances.map(f => f.id));
        const newFinances = (restoredData.shopFinances || []).filter(f => !existingFinanceIds.has(f.id));
        setShopFinances(prev => [...prev, ...newFinances]);
      }
    } catch (err) {
      console.error("Error during restore:", err);
      throw err;
    }
  };

  // --- RENDERS ---

  // HOME SCREEN (Apple "Less is more" Minimalist Canvas)
  const renderHome = () => {
    const visibleAccounts = accounts.filter(a => a.id !== AccountType.TET_SAVING);

    return (
      <div className="space-y-5 pb-28 pt-1">
        {/* 1. Minimal Top App Bar (52px) */}
        <header className="h-[52px] flex items-center justify-between gap-3 px-1">
          <h1 className="text-[22px] font-semibold tracking-tight text-[#1d1d1f] whitespace-nowrap">
            Ví tiền
          </h1>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowQRScanner(true)}
              className="min-h-[40px] px-3.5 rounded-full bg-white hover:bg-[#fcfcfd] border border-black/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.03)] flex items-center gap-1.5 text-xs font-semibold text-[#1d1d1f] active:scale-95 transition-all whitespace-nowrap"
              title="Quét mã QR để chuyển tiền"
            >
              <span className="material-symbols-rounded text-base text-[#0071e3]">qr_code_scanner</span>
              <span>Quét QR</span>
            </button>
            <button
              type="button"
              onClick={() => setShowUtilitiesMenu(true)}
              className="w-[40px] h-[40px] rounded-full bg-white hover:bg-[#fcfcfd] border border-black/[0.06] shadow-[0_2px_8px_rgba(0,0,0,0.03)] flex items-center justify-center text-[#1d1d1f] active:scale-95 transition-all shrink-0"
              title="Tiện ích & Bảo mật"
              aria-label="Mở menu tiện ích"
            >
              <span className="material-symbols-rounded text-xl">more_horiz</span>
            </button>
          </div>
        </header>

        {/* 2. Pure Asset Hero (No Nested Cards) */}
        <section className="rounded-[28px] bg-white border border-black/[0.05] p-6 shadow-[0_2px_20px_rgba(0,0,0,0.03)]">
          <p className="text-xs font-medium text-[#6e6e73] mb-1">Tổng tài sản</p>
          <p className="text-[34px] leading-tight sm:text-[38px] font-semibold tracking-tight text-[#1d1d1f] tabular-nums">
            {formatCurrency(totalBalance)}
          </p>

          {/* Hairline-separated Mèo Balance Strip */}
          <div className="mt-5 pt-4 border-t border-black/[0.06] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#6e6e73]">
                {isCredit ? 'Mèo có dư' : 'Mèo đang nợ'}
              </p>
              <p className={`text-[15px] font-semibold tracking-tight tabular-nums ${
                isCredit ? 'text-[#1d7a34]' : 'text-[#c96f00]'
              }`}>
                {formatCurrency(Math.abs(meoDebt))}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleMeoDeposit}
                className="min-h-[38px] px-3 py-1.5 rounded-full text-xs font-semibold bg-[#f5f5f7] hover:bg-[#e8e8ed] active:scale-95 text-[#1d1d1f] transition-all whitespace-nowrap"
              >
                +300k
              </button>
              <button
                type="button"
                onClick={() => setShowBill(true)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#1d1d1f] hover:bg-black active:scale-95 text-white transition-all whitespace-nowrap"
              >
                Chốt sổ
              </button>
            </div>
          </div>
        </section>

        {/* 3. Primary Thumb-Zone CTA -> Opens Focused Quick Add Bottom Sheet */}
        <button
          type="button"
          onClick={() => setShowQuickAddSheet(true)}
          className="w-full min-h-[50px] py-3 rounded-full bg-[#1d1d1f] hover:bg-black text-white font-semibold text-sm shadow-[0_6px_20px_rgba(0,0,0,0.12)] active:scale-[0.98] transition-all flex items-center justify-center gap-2"
        >
          <span className="material-symbols-rounded text-lg">add</span>
          <span>Ghi giao dịch</span>
        </button>

        {/* 4. Interactive Apple Wallet Metallic Card Stack */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="text-base font-semibold tracking-tight text-[#1d1d1f] whitespace-nowrap">
              Ví của tôi
            </h2>
            <div className="flex items-center gap-1.5 shrink-0">
              {visibleAccounts.length > 1 && (
                <button
                  type="button"
                  onClick={() => setIsWalletDeckExpanded((prev) => !prev)}
                  aria-expanded={isWalletDeckExpanded}
                  className="min-h-[40px] px-3 py-1.5 rounded-full bg-black/[0.04] hover:bg-black/[0.08] text-xs font-semibold text-[#1d1d1f] active:scale-95 transition-all flex items-center gap-1 whitespace-nowrap"
                >
                  <span className="material-symbols-rounded text-[16px]">
                    {isWalletDeckExpanded ? 'unfold_less' : 'layers'}
                  </span>
                  <span>{isWalletDeckExpanded ? 'Thu gọn' : 'Xòe thẻ'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowTransfer(true)}
                className="min-h-[40px] px-2.5 py-1.5 text-xs font-semibold text-[#0071e3] hover:opacity-80 active:scale-95 transition-all flex items-center gap-1 whitespace-nowrap"
              >
                <span className="material-symbols-rounded text-base">swap_horiz</span>
                <span>Chuyển ví</span>
              </button>
            </div>
          </div>

          {(() => {
            const CARD_HEIGHT = 156;
            const STACK_PEEK = 56;
            const EXPANDED_GAP = 12;
            const count = visibleAccounts.length;
            const collapsedHeight = count > 0 ? (count - 1) * STACK_PEEK + CARD_HEIGHT : 0;
            const expandedHeight = count > 0 ? count * CARD_HEIGHT + Math.max(0, count - 1) * EXPANDED_GAP : 0;

            return (
              <motion.div
                className="relative w-full"
                initial={false}
                animate={{ height: isWalletDeckExpanded ? expandedHeight : collapsedHeight }}
                transition={{ type: 'spring', stiffness: 360, damping: 34, mass: 0.9 }}
              >
                {visibleAccounts.map((acc, index) => {
                  const isFrontCard = index === count - 1;
                  const isPeeking = !isWalletDeckExpanded && !isFrontCard;
                  const targetY = isWalletDeckExpanded
                    ? index * (CARD_HEIGHT + EXPANDED_GAP)
                    : index * STACK_PEEK;
                  const targetScale = !isWalletDeckExpanded
                    ? 1 - (count - 1 - index) * 0.018
                    : 1;

                  return (
                    <motion.div
                      key={acc.id}
                      initial={false}
                      animate={{ y: targetY, scale: targetScale }}
                      transition={{ type: 'spring', stiffness: 360, damping: 34, mass: 0.9 }}
                      style={{ zIndex: index + 1, transformOrigin: 'top center' }}
                      className="absolute top-0 inset-x-0"
                    >
                      <AccountCard
                        account={acc}
                        totalBalance={totalBalance}
                        isPeeking={isPeeking}
                        isStacked={!isWalletDeckExpanded}
                        onSelect={() => {
                          if (!isWalletDeckExpanded && !isFrontCard) {
                            setIsWalletDeckExpanded(true);
                          } else {
                            setInspectingWalletId(acc.id);
                          }
                        }}
                      />
                    </motion.div>
                  );
                })}
              </motion.div>
            );
          })()}
        </section>

        {/* 5. Calm Monthly Cashflow Overview */}
        <MonthlyStats transactions={transactions} />
      </div>
    );
  };

  // HISTORY SCREEN (Apple Wallet Feed with Search, Wallet & Date Range Filters)
  const renderHistory = () => {
    const rawQuery = historySearch.trim();
    const normQuery = normalizeViText(rawQuery);
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysAgo = startOfToday - 6 * 24 * 60 * 60 * 1000;
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    const filteredTransactions = transactions
      .filter(t => {
        // 1. Segment filter (Mèo / Tôi / Hoá đơn)
        let matchesSegment = true;
        if (historyFilter === 'BILL') {
          matchesSegment = t.type === TransactionType.SETTLEMENT;
        } else if (historyFilter === 'ME') {
          matchesSegment = (
            (t.splitType === SplitType.ME_ONLY || t.splitType === SplitType.SHARED || t.type === TransactionType.TRANSFER || t.type === TransactionType.INCOME) && 
            t.type !== TransactionType.SETTLEMENT
          );
        } else if (historyFilter === 'MEO') {
          matchesSegment = (
            (t.splitType === SplitType.SHARED || t.splitType === SplitType.MEO_ONLY || t.splitType === SplitType.MEO_PAID) && 
            t.type !== TransactionType.SETTLEMENT
          );
        }
        if (!matchesSegment) return false;

        // 2. Wallet filter
        if (historyWalletFilter !== 'ALL') {
          if (t.accountId !== historyWalletFilter && t.toAccountId !== historyWalletFilter) {
            return false;
          }
        }

        // 3. Date range filter
        const txTime = new Date(t.date).getTime();
        if (historyDatePreset === 'TODAY') {
          if (txTime < startOfToday) return false;
        } else if (historyDatePreset === '7D') {
          if (txTime < sevenDaysAgo) return false;
        } else if (historyDatePreset === 'MONTH') {
          if (txTime < startOfMonth) return false;
        } else if (historyDatePreset === 'CUSTOM') {
          if (historyStartDate) {
            const sTime = new Date(historyStartDate.getFullYear(), historyStartDate.getMonth(), historyStartDate.getDate()).getTime();
            if (txTime < sTime) return false;
          }
          if (historyEndDate) {
            const eTime = new Date(historyEndDate.getFullYear(), historyEndDate.getMonth(), historyEndDate.getDate(), 23, 59, 59, 999).getTime();
            if (txTime > eTime) return false;
          }
        }

        // 4. Keyword search (accent-insensitive, includes source & destination wallets)
        if (normQuery) {
          const descMatch = normalizeViText(t.description || '').includes(normQuery);
          const accName = normalizeViText(accounts.find(a => a.id === t.accountId)?.name || '');
          const toAccName = t.toAccountId ? normalizeViText(accounts.find(a => a.id === t.toAccountId)?.name || '') : '';
          if (!descMatch && !accName.includes(normQuery) && !toAccName.includes(normQuery)) {
            return false;
          }
        }

        return true;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const groupedTxs = groupTransactionsByDate(filteredTransactions);
    const sortedDates = Object.keys(groupedTxs).sort((a, b) => {
      const maxA = Math.max(...groupedTxs[a].map(t => new Date(t.date).getTime()));
      const maxB = Math.max(...groupedTxs[b].map(t => new Date(t.date).getTime()));
      return maxB - maxA;
    });

    const totalIn = filteredTransactions
      .filter(t => t.type === TransactionType.INCOME || t.type === TransactionType.SETTLEMENT)
      .reduce((sum, t) => sum + t.amount, 0);
    
    const totalOut = filteredTransactions
      .filter(t => t.type === TransactionType.EXPENSE && t.splitType !== SplitType.MEO_PAID)
      .reduce((sum, t) => sum + (t.splitType === SplitType.SHARED ? t.amount / 2 : t.amount), 0);

    const hasActiveExtraFilters = Boolean(rawQuery) || historyWalletFilter !== 'ALL' || historyDatePreset !== 'ALL';

    const activeFilterCount =
      (historyWalletFilter !== 'ALL' ? 1 : 0) + (historyDatePreset !== 'ALL' ? 1 : 0);

    return (
      <div className="pb-28 pt-1 space-y-4">
        {/* Minimal Header & Segment Filter */}
        <header className="h-[52px] flex items-center justify-between gap-2 px-1">
          <h1 className="text-[22px] font-semibold tracking-tight text-[#1d1d1f] whitespace-nowrap">
            Dòng tiền
          </h1>

          <div className="flex bg-[#e5e5ea] p-1 rounded-full shrink-0">
            {(['MEO', 'ME', 'BILL'] as const).map((filter) => (
              <button 
                key={filter}
                onClick={() => setHistoryFilter(filter)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap ${
                  historyFilter === filter 
                    ? 'bg-white text-[#1d1d1f] shadow-sm' 
                    : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                {filter === 'MEO' ? 'Mèo' : filter === 'ME' ? 'Tôi' : 'Hoá đơn'}
              </button>
            ))}
          </div>
        </header>

        {/* Clean Search Bar + Collapsible Filter Drawer */}
        <div className="bg-white rounded-3xl p-3 border border-black/[0.05] shadow-[0_2px_16px_rgba(0,0,0,0.02)] space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0 bg-[#f5f5f7] rounded-2xl px-3.5 py-2.5 flex items-center gap-2">
              <span className="material-symbols-rounded text-[#6e6e73] text-lg shrink-0">search</span>
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Tìm nội dung hoặc tên ví..."
                className="w-full bg-transparent text-base placeholder:text-xs font-medium text-[#1d1d1f] placeholder-[#6e6e73]/70 outline-none"
              />
              {historySearch && (
                <button
                  type="button"
                  onClick={() => setHistorySearch('')}
                  className="w-6 h-6 rounded-full bg-black/10 flex items-center justify-center text-[#1d1d1f] hover:bg-black/15 shrink-0"
                  title="Xoá tìm kiếm"
                >
                  <span className="material-symbols-rounded text-sm">close</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowHistoryFilters((v) => !v)}
              className={`min-h-[40px] px-3 rounded-2xl text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 border ${
                showHistoryFilters || activeFilterCount > 0
                  ? 'bg-[#0071e3]/10 text-[#0071e3] border-[#0071e3]/25'
                  : 'bg-[#f5f5f7] text-[#1d1d1f] border-transparent hover:bg-[#e8e8ed]'
              }`}
              aria-expanded={showHistoryFilters}
            >
              <span className="material-symbols-rounded text-base">tune</span>
              <span>Lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
            </button>
          </div>

          {showHistoryFilters && (
            <div className="space-y-2 pt-1.5 border-t border-black/[0.05]">
              {/* Wallet Filter Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <button
                  type="button"
                  onClick={() => setHistoryWalletFilter('ALL')}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all ${
                    historyWalletFilter === 'ALL'
                      ? 'bg-[#1d1d1f] text-white shadow-xs'
                      : 'bg-[#f5f5f7] text-[#6e6e73] hover:text-[#1d1d1f]'
                  }`}
                >
                  Tất cả ví
                </button>
                {accounts.map(acc => (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setHistoryWalletFilter(acc.id)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all ${
                      historyWalletFilter === acc.id
                        ? 'bg-[#0071e3] text-white shadow-xs'
                        : 'bg-[#f5f5f7] text-[#6e6e73] hover:text-[#1d1d1f]'
                    }`}
                  >
                    {acc.name}
                  </button>
                ))}
              </div>

              {/* Date Preset Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {([
                  { id: 'ALL', label: 'Mọi lúc' },
                  { id: 'TODAY', label: 'Hôm nay' },
                  { id: '7D', label: '7 ngày' },
                  { id: 'MONTH', label: 'Tháng này' },
                  { id: 'CUSTOM', label: 'Tuỳ chọn' }
                ] as const).map(preset => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setHistoryDatePreset(preset.id)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all ${
                      historyDatePreset === preset.id
                        ? 'bg-[#1d1d1f] text-white shadow-xs'
                        : 'bg-[#f5f5f7] text-[#6e6e73] hover:text-[#1d1d1f]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {/* Custom Date Range Pickers */}
              {historyDatePreset === 'CUSTOM' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="bg-[#f5f5f7] rounded-xl px-3 py-2 border border-black/[0.04]">
                    <p className="text-[11px] font-medium text-[#6e6e73] mb-0.5">Từ ngày</p>
                    <DatePicker
                      selected={historyStartDate}
                      onChange={(d: Date | null) => setHistoryStartDate(d)}
                      dateFormat="dd/MM/yyyy"
                      locale={vi}
                      formatWeekDay={formatShortWeekday}
                      placeholderText="Chọn ngày"
                      isClearable
                      customInput={
                        <DatePickerTriggerButton
                          placeholder="Chọn ngày"
                          className={`w-full text-left text-xs font-semibold text-[#1d1d1f] bg-transparent outline-none cursor-pointer ${historyStartDate ? 'pr-6' : ''}`}
                        />
                      }
                    />
                  </div>
                  <div className="bg-[#f5f5f7] rounded-xl px-3 py-2 border border-black/[0.04]">
                    <p className="text-[11px] font-medium text-[#6e6e73] mb-0.5">Đến ngày</p>
                    <DatePicker
                      selected={historyEndDate}
                      onChange={(d: Date | null) => setHistoryEndDate(d)}
                      dateFormat="dd/MM/yyyy"
                      locale={vi}
                      formatWeekDay={formatShortWeekday}
                      placeholderText="Chọn ngày"
                      isClearable
                      customInput={
                        <DatePickerTriggerButton
                          placeholder="Chọn ngày"
                          className={`w-full text-left text-xs font-semibold text-[#1d1d1f] bg-transparent outline-none cursor-pointer ${historyEndDate ? 'pr-6' : ''}`}
                        />
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {hasActiveExtraFilters && (
            <div className="flex items-center justify-between pt-1.5 border-t border-black/[0.04] text-[11px] text-[#6e6e73]">
              <span>Tìm thấy <strong className="text-[#1d1d1f] tabular-nums">{filteredTransactions.length}</strong> giao dịch</span>
              <button
                type="button"
                onClick={() => {
                  setHistorySearch('');
                  setHistoryWalletFilter('ALL');
                  setHistoryDatePreset('ALL');
                  setHistoryStartDate(null);
                  setHistoryEndDate(null);
                }}
                className="font-semibold text-[#0071e3] hover:underline"
              >
                Đặt lại bộ lọc
              </button>
            </div>
          )}
        </div>

        {/* Minimalist Unboxed Hairline Summary */}
        <div className="bg-white rounded-2xl border border-black/[0.05] shadow-[0_2px_12px_rgba(0,0,0,0.02)] grid grid-cols-2 divide-x divide-black/[0.05] p-4">
          <div className="pr-3 min-w-0">
            <p className="text-xs font-medium text-[#6e6e73] mb-0.5">Tổng thu</p>
            <p className="text-base sm:text-lg font-semibold text-[#1d7a34] tabular-nums truncate">{formatCurrency(totalIn)}</p>
          </div>
          <div className="pl-4 min-w-0">
            <p className="text-xs font-medium text-[#6e6e73] mb-0.5">Tổng chi</p>
            <p className="text-base sm:text-lg font-semibold text-[#1d1d1f] tabular-nums truncate">{formatCurrency(totalOut)}</p>
          </div>
        </div>
        
        {/* Transaction Grouped List */}
        {sortedDates.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="w-16 h-16 rounded-full bg-black/[0.04] flex items-center justify-center text-[#6e6e73] mb-3">
              <span className="material-symbols-rounded text-2xl">receipt_long</span>
            </div>
            <p className="text-sm font-semibold text-[#1d1d1f]">Không tìm thấy giao dịch</p>
            <p className="text-xs text-[#6e6e73] mt-1">
              {hasActiveExtraFilters ? 'Thử thay đổi từ khoá hoặc bộ lọc bên trên' : 'Các giao dịch phát sinh sẽ hiển thị tại đây'}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {sortedDates.map(date => (
              <div key={date}>
                <p className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-2 px-2">
                  {date}
                </p>

                <div className="bg-white rounded-2xl shadow-[0_2px_16px_rgba(0,0,0,0.02)] border border-black/[0.05] divide-y divide-black/[0.04] overflow-hidden">
                  {groupedTxs[date].map((t) => {
                    const isMeoPaid = t.splitType === SplitType.MEO_PAID;
                    const isTransfer = t.type === TransactionType.TRANSFER;
                    const isSettlement = t.type === TransactionType.SETTLEMENT;
                    const isShared = t.splitType === SplitType.SHARED;
                    const isIncome = t.type === TransactionType.INCOME;
                    const isMeoDeposit = isIncome && isMeoPaid;
                    const isMeoDirectExpense = !isIncome && isMeoPaid;
                    const displayAmount = isShared ? t.amount / 2 : t.amount;
                    const locked = isLockedBySettlement(t);

                    return (
                      <div
                        key={t.id}
                        onClick={() => {
                          if (isSettlement) handleViewBill(t);
                        }}
                        className={`px-3 py-3.5 flex items-center gap-2.5 hover:bg-black/[0.01] transition-colors ${isSettlement ? 'cursor-pointer' : ''}`}
                      >
                        <div 
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isSettlement ? 'bg-[#5856d6]/10 text-[#5856d6]' :
                            isIncome ? 'bg-[#34c759]/10 text-[#34c759]' :
                            isMeoDirectExpense ? 'bg-[#ff9500]/10 text-[#c96f00]' :
                            isTransfer ? 'bg-[#0071e3]/10 text-[#0071e3]' :
                            'bg-black/[0.04] text-[#1d1d1f]'
                          }`}
                        >
                          <span className="material-symbols-rounded text-[17px]">
                            {isSettlement ? 'receipt' : isMeoPaid ? 'price_check' : isIncome ? 'trending_up' : isTransfer ? 'swap_horiz' : 'shopping_bag'}
                          </span>
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <h5 className="font-semibold text-[13px] text-[#1d1d1f] truncate">{t.description}</h5>
                            {locked && (
                              <span className="material-symbols-rounded text-xs text-[#0071e3] shrink-0" title="Đã quyết toán">verified</span>
                            )}
                          </div>
                          
                          <div className="flex items-center gap-1 text-[11px] text-[#6e6e73] truncate">
                            <span className="shrink-0">{accounts.find(a => a.id === t.accountId)?.name}</span>
                            {isTransfer && t.toAccountId && (
                              <span className="truncate">→ {accounts.find(a => a.id === t.toAccountId)?.name}</span>
                            )}
                            {!isTransfer && !isSettlement && !isIncome && (
                              <>
                                <span>·</span>
                                <span className="truncate">{SPLIT_OPTIONS.find(o => o.id === t.splitType)?.label}</span>
                              </>
                            )}
                            {isMeoDeposit && (
                              <>
                                <span>·</span>
                                <span className="truncate">Mèo đóng quỹ</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <p className={`font-semibold text-[12.5px] tracking-tight tabular-nums mr-0.5 ${
                            isSettlement ? 'text-[#5856d6]' :
                            isIncome ? 'text-[#1d7a34]' :
                            isMeoDirectExpense || isTransfer ? 'text-[#6e6e73]' :
                            'text-[#1d1d1f]'
                          }`}>
                            {isSettlement || isIncome ? '+' : isTransfer || isMeoDirectExpense ? '' : '-'}{formatCurrency(displayAmount)}
                          </p>
                          
                          {!locked ? (
                            <div className="flex items-center -mr-1">
                              <button 
                                type="button"
                                onClick={(e) => { e.stopPropagation(); handleEditTransaction(t); }} 
                                className="w-9 h-9 rounded-full flex items-center justify-center text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-black/[0.04] active:scale-95 transition-all"
                                title="Sửa giao dịch"
                                aria-label="Sửa giao dịch"
                              >
                                <span className="material-symbols-rounded text-[16px]">edit</span>
                              </button>
                              <button 
                                type="button"
                                onClick={(e) => { e.stopPropagation(); handleDeleteTransaction(t.id); }} 
                                className="w-9 h-9 rounded-full flex items-center justify-center text-[#6e6e73] hover:text-[#ff3b30] hover:bg-[#ff3b30]/10 active:scale-95 transition-all"
                                title="Xoá giao dịch"
                                aria-label="Xoá giao dịch"
                              >
                                <span className="material-symbols-rounded text-[16px]">delete</span>
                              </button>
                            </div>
                          ) : (
                            <div className="w-8 h-9 flex items-center justify-center text-[#6e6e73]/50" title="Đã quyết toán">
                              <span className="material-symbols-rounded text-sm">lock</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  // SHOP SCREEN (Apple Store Manager aesthetic with Wallet Sync, Order Status & Stock Controls)
  const renderShop = () => {
    const activeFinances = shopFinances.filter(f => f.shopId === activeShop).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const shopIncome = activeFinances.filter(f => f.type === 'INCOME').reduce((s, f) => s + f.amount, 0);
    const shopExpense = activeFinances.filter(f => f.type === 'EXPENSE').reduce((s, f) => s + f.amount, 0);
    const shopProfit = shopIncome - shopExpense;

    const FINANCE_CATEGORIES = [
      'Doanh thu trực tiếp', 'Doanh thu sàn TMĐT', 'Văn phòng phẩm', 'Vật tư đóng gói', 
      'In ấn - Sản xuất', 'Tiền vận chuyển', 'Quảng cáo', 'Khác'
    ];

    const ORDER_STATUSES = ['Chưa Gửi Hàng', 'Đang Giao', 'Hoàn Tất', 'Đã Huỷ'] as const;

    const getOrderStatusTextStyle = (status: string) => {
      switch (status) {
        case 'Hoàn Tất':
          return 'text-[#1d7a34]';
        case 'Đang Giao':
          return 'text-[#0071e3]';
        case 'Đã Huỷ':
          return 'text-[#ff3b30]';
        default:
          return 'text-[#b25e00]';
      }
    };

    const getOrderProductQtyMap = (order: any): Map<string, number> => {
      const map = new Map<string, number>();
      try {
        const parsed = JSON.parse(order.productId);
        if (Array.isArray(parsed) && parsed.length > 0) {
          parsed.forEach((item: any) => {
            if (!item?.productId) return;
            const q = Math.max(0, Number(item.qty) || 0);
            if (q > 0) map.set(item.productId, (map.get(item.productId) || 0) + q);
          });
          return map;
        }
      } catch {
        // Plain product ID fallback
      }
      if (order.productId && Number(order.qty) > 0) {
        map.set(order.productId, Number(order.qty));
      }
      return map;
    };

    const getOrderItemsSummary = (order: any) => {
      try {
        const parsed = JSON.parse(order.productId);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed
            .map((item: any) => {
              const prod = products.find(p => p.id === item.productId);
              const name = prod?.name || 'Sản phẩm';
              return `${item.qty || 1}× ${name}`;
            })
            .join(', ');
        }
      } catch {
        // Fallback when productId is a plain product ID
      }
      const single = products.find(p => p.id === order.productId);
      return single ? `${order.qty || 1}× ${single.name}` : `Số lượng: ${order.qty || 1}`;
    };

    const handleAddFinance = async () => {
      const amountVal = parseSmartAmount(finForm.amount);
      if (amountVal <= 0 || !finForm.desc.trim()) {
        showToast('Vui lòng nhập số tiền và ghi chú hợp lệ', 'error');
        return;
      }

      const targetAcc = accounts.find(a => a.id === finForm.accountId);
      const newFinance = {
        id: Date.now().toString(),
        shopId: activeShop,
        type: finForm.type as 'INCOME' | 'EXPENSE',
        amount: amountVal,
        description: finForm.desc.trim(),
        category: finForm.category,
        date: finForm.date.toISOString(),
        accountId: finForm.accountId
      };

      try {
        setIsLoading(true);
        const ops: Promise<any>[] = [supabaseService.addShopFinance(newFinance)];
        let nextBalance: number | null = null;
        if (targetAcc) {
          nextBalance = finForm.type === 'INCOME' ? targetAcc.balance + amountVal : targetAcc.balance - amountVal;
          ops.push(supabaseService.updateAccountBalance(targetAcc.id, nextBalance));
        }

        await Promise.all(ops);
        setShopFinances(prev => [newFinance, ...prev]);
        if (targetAcc && nextBalance !== null) {
          setAccounts(prev => prev.map(a => a.id === targetAcc.id ? { ...a, balance: nextBalance! } : a));
        }
        setFinForm({ type: 'INCOME', amount: '', desc: '', category: 'Khác', date: new Date(), accountId: finForm.accountId });
        setShowShopFinanceForm(false);
        showToast(
          targetAcc
            ? `Đã lưu & ${finForm.type === 'INCOME' ? 'cộng vào' : 'trừ từ'} ${targetAcc.name}`
            : 'Đã lưu giao dịch shop',
          'success'
        );
      } catch (error) {
        console.error("Error adding finance:", error);
        showToast('Lỗi khi thêm giao dịch shop', 'error');
      } finally {
        setIsLoading(false);
      }
    };

    const handleDeleteShopFinance = (f: any) => {
      const linkedAcc = f.accountId ? accounts.find(a => a.id === f.accountId) : null;
      setConfirmDialog({
        title: 'Xoá giao dịch shop?',
        message: linkedAcc
          ? `"${f.description}" sẽ bị xoá và hoàn lại ${formatCurrency(f.amount)} vào ${linkedAcc.name}.`
          : `"${f.description}" sẽ bị xoá khỏi lịch sử shop.`,
        confirmLabel: 'Xoá ngay',
        destructive: true,
        onConfirm: async () => {
          try {
            const ops: Promise<any>[] = [supabaseService.deleteShopFinance(f.id)];
            let reversedBal: number | null = null;
            if (linkedAcc) {
              reversedBal = f.type === 'INCOME' ? linkedAcc.balance - f.amount : linkedAcc.balance + f.amount;
              ops.push(supabaseService.updateAccountBalance(linkedAcc.id, reversedBal));
            }
            await Promise.all(ops);
            setShopFinances(prev => prev.filter(x => x.id !== f.id));
            if (linkedAcc && reversedBal !== null) {
              setAccounts(prev => prev.map(a => a.id === linkedAcc.id ? { ...a, balance: reversedBal! } : a));
            }
            setConfirmDialog(null);
            showToast('Đã xoá giao dịch shop', 'success');
          } catch (e) {
            setConfirmDialog(null);
            showToast('Lỗi xoá giao dịch shop', 'error');
          }
        }
      });
    };

    const handleUpdateOrderStatus = async (orderId: string, newStatus: string) => {
      const targetOrder = orders.find(o => o.id === orderId);
      if (!targetOrder) return;
      const oldStatus = targetOrder.status || 'Chưa Gửi Hàng';
      if (oldStatus === newStatus) return;

      const qtyMap = getOrderProductQtyMap(targetOrder);
      const isCancelling = oldStatus !== 'Đã Huỷ' && newStatus === 'Đã Huỷ';
      const isReopening = oldStatus === 'Đã Huỷ' && newStatus !== 'Đã Huỷ';

      if (isReopening && qtyMap.size > 0) {
        for (const [prodId, qty] of qtyMap.entries()) {
          const prod = products.find(p => p.id === prodId);
          if (prod && Number(prod.stock || 0) < qty) {
            showToast(`Không đủ tồn kho "${prod.name}" (còn ${prod.stock}, cần ${qty}) để khôi phục đơn.`, 'error');
            return;
          }
        }
      }

      try {
        await supabaseService.updateShopOrder(orderId, { status: newStatus });

        if ((isCancelling || isReopening) && qtyMap.size > 0) {
          const direction = isCancelling ? 1 : -1;
          const stockOps: Promise<any>[] = [];
          const nextProducts = products.map(p => {
            const qty = qtyMap.get(p.id);
            if (!qty) return p;
            const nextStock = Math.max(0, Number(p.stock || 0) + direction * qty);
            stockOps.push(supabaseService.updateShopProductStock(p.id, nextStock));
            return { ...p, stock: nextStock };
          });
          if (stockOps.length > 0) {
            await Promise.all(stockOps);
            setProducts(nextProducts);
          }
        }

        setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status: newStatus } : o));
        showToast(
          isCancelling
            ? 'Đã huỷ đơn và hoàn lại tồn kho'
            : isReopening
            ? `Đã khôi phục đơn (${newStatus}) và trừ tồn kho`
            : `Đã cập nhật trạng thái: ${newStatus}`,
          'success'
        );
      } catch (e) {
        showToast('Không thể cập nhật trạng thái đơn hàng', 'error');
      }
    };

    const handleDeleteOrder = (order: any) => {
      const wasActive = (order.status || 'Chưa Gửi Hàng') !== 'Đã Huỷ';
      const qtyMap = wasActive ? getOrderProductQtyMap(order) : new Map<string, number>();

      setConfirmDialog({
        title: 'Xoá đơn hàng?',
        message: wasActive && qtyMap.size > 0
          ? `Xoá đơn hàng của "${order.name}" (${formatCurrency(order.totalAmount || 0)}) và hoàn trả số lượng sản phẩm vào kho?`
          : `Xoá đơn hàng của "${order.name}" (${formatCurrency(order.totalAmount || 0)})?`,
        confirmLabel: 'Xoá đơn',
        destructive: true,
        onConfirm: async () => {
          try {
            await supabaseService.deleteShopOrder(order.id);

            if (wasActive && qtyMap.size > 0) {
              const stockOps: Promise<any>[] = [];
              const nextProducts = products.map(p => {
                const qty = qtyMap.get(p.id);
                if (!qty) return p;
                const nextStock = Math.max(0, Number(p.stock || 0) + qty);
                stockOps.push(supabaseService.updateShopProductStock(p.id, nextStock));
                return { ...p, stock: nextStock };
              });
              if (stockOps.length > 0) {
                await Promise.all(stockOps);
                setProducts(nextProducts);
              }
            }

            setOrders(prev => prev.filter(o => o.id !== order.id));
            setConfirmDialog(null);
            showToast(wasActive && qtyMap.size > 0 ? 'Đã xoá đơn hàng và hoàn lại kho' : 'Đã xoá đơn hàng', 'success');
          } catch (e) {
            setConfirmDialog(null);
            showToast('Lỗi xoá đơn hàng', 'error');
          }
        }
      });
    };

    const handleAdjustProductStock = async (prod: any, delta: number) => {
      const nextStock = Math.max(0, Number(prod.stock || 0) + delta);
      if (nextStock === prod.stock) return;
      try {
        await supabaseService.updateShopProductStock(prod.id, nextStock);
        setProducts(prev => prev.map(p => p.id === prod.id ? { ...p, stock: nextStock } : p));
      } catch (e) {
        showToast('Không thể cập nhật tồn kho', 'error');
      }
    };

    const handleOpenEditProduct = (prod: any) => {
      setEditingProduct(prod);
      setEditProdForm({
        name: prod.name || '',
        originalPrice: formatNumberInput(String(prod.originalPrice || 0)),
        sellingPrice: formatNumberInput(String(prod.sellingPrice || 0)),
        stock: String(prod.stock ?? 0)
      });
    };

    const handleDeleteProduct = (prod: any) => {
      setConfirmDialog({
        title: 'Xoá sản phẩm khỏi kho?',
        message: `Sản phẩm "${prod.name}" sẽ bị xoá khỏi danh sách kho hàng.`,
        confirmLabel: 'Xoá sản phẩm',
        destructive: true,
        onConfirm: async () => {
          try {
            await supabaseService.deleteShopProduct(prod.id);
            setProducts(prev => prev.filter(p => p.id !== prod.id));
            setConfirmDialog(null);
            showToast('Đã xoá sản phẩm khỏi kho', 'success');
          } catch (e) {
            setConfirmDialog(null);
            showToast('Lỗi xoá sản phẩm', 'error');
          }
        }
      });
    };

    return (
      <div className="pb-28 pt-1 space-y-5">
        {/* Clean Minimal Shop Header */}
        <header className="h-[52px] flex items-center justify-between px-1">
          <h1 className="text-[22px] font-semibold tracking-tight text-[#1d1d1f]">Elank Studio</h1>
        </header>

        {/* Apple Segmented View Switcher */}
        <div className="bg-[#e5e5ea] p-1 rounded-full flex">
          {(['finance', 'orders', 'inventory'] as const).map(view => (
            <button
              key={view}
              onClick={() => setShopView(view)}
              className={`flex-1 py-2 rounded-full text-xs font-semibold transition-all ${
                shopView === view 
                  ? 'bg-white text-[#1d1d1f] shadow-sm' 
                  : 'text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              {view === 'finance' ? 'Tài chính' : view === 'orders' ? 'Đơn hàng' : 'Kho hàng'}
            </button>
          ))}
        </div>

        {/* Sub-view: Finance */}
        {shopView === 'finance' && (
          <div className="space-y-4">
            {/* Profit Card (Apple White Titanium) */}
            <div className="bg-white rounded-3xl p-6 text-[#1d1d1f] shadow-[0_2px_20px_rgba(0,0,0,0.03)] border border-black/[0.05]">
              <p className="text-xs font-medium text-[#6e6e73] mb-1">Lợi nhuận ròng</p>
              <h3 className="text-3xl font-semibold tracking-tight text-[#1d1d1f] mb-4 tabular-nums">{formatCurrency(shopProfit)}</h3>
              
              <div className="grid grid-cols-2 gap-3 pt-3.5 border-t border-black/[0.06] text-xs">
                <div>
                  <span className="text-[#6e6e73] block mb-0.5">Tổng thu</span>
                  <span className="font-semibold text-[#1d7a34] tabular-nums">{formatCurrency(shopIncome)}</span>
                </div>
                <div className="border-l border-black/[0.05] pl-3">
                  <span className="text-[#6e6e73] block mb-0.5">Tổng chi</span>
                  <span className="font-semibold text-[#ff3b30] tabular-nums">{formatCurrency(shopExpense)}</span>
                </div>
              </div>
            </div>

            {/* Section Header with Collapsible + Ghi thu / chi */}
            <div className="flex items-center justify-between px-1">
              <p className="text-sm font-semibold text-[#1d1d1f]">
                Giao dịch shop ({activeFinances.length})
              </p>
              <div className="flex items-center gap-3">
                {shopFinanceLimit > 20 && activeFinances.length > 20 && (
                  <button
                    type="button"
                    onClick={() => setShopFinanceLimit(20)}
                    className="text-xs font-semibold text-[#6e6e73] hover:text-[#1d1d1f]"
                  >
                    Thu gọn
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowShopFinanceForm((v) => !v)}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white border border-black/[0.08] text-[#1d1d1f] shadow-xs active:scale-95 transition-all"
                >
                  {showShopFinanceForm ? 'Đóng' : '+ Ghi thu / chi'}
                </button>
              </div>
            </div>

            {/* Expandable Add Finance Form */}
            {showShopFinanceForm && (
              <div className="bg-white rounded-3xl p-5 border border-black/[0.05] shadow-[0_2px_20px_rgba(0,0,0,0.03)] space-y-3.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-[#1d1d1f]">Ghi nhận thu / chi shop</p>
                  <span className="text-[11px] font-medium text-[#6e6e73]">Đồng bộ vào ví</span>
                </div>
                
                <div className="flex bg-[#f5f5f7] p-1 rounded-full">
                  <button 
                    onClick={() => setFinForm({...finForm, type: 'INCOME'})}
                    className={`flex-1 py-2 rounded-full text-xs font-semibold transition-all ${
                      finForm.type === 'INCOME' ? 'bg-white text-[#1d7a34] shadow-sm' : 'text-[#6e6e73]'
                    }`}
                  >
                    Thu vào
                  </button>
                  <button 
                    onClick={() => setFinForm({...finForm, type: 'EXPENSE'})}
                    className={`flex-1 py-2 rounded-full text-xs font-semibold transition-all ${
                      finForm.type === 'EXPENSE' ? 'bg-white text-[#ff3b30] shadow-sm' : 'text-[#6e6e73]'
                    }`}
                  >
                    Chi ra
                  </button>
                </div>

                <input 
                  type="text"
                  inputMode="numeric"
                  placeholder="Số tiền (VNĐ)" 
                  value={finForm.amount} 
                  onChange={e => setFinForm({...finForm, amount: formatNumberInput(e.target.value)})}
                  className="w-full bg-[#f5f5f7] border border-black/[0.04] px-4 py-3 rounded-2xl text-base placeholder:text-sm font-semibold outline-none text-[#1d1d1f] tabular-nums"
                />

                <div className="grid grid-cols-2 gap-2">
                  <select 
                    value={finForm.category} 
                    onChange={e => setFinForm({...finForm, category: e.target.value})}
                    className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3.5 py-3 rounded-2xl text-base font-medium outline-none text-[#1d1d1f]"
                  >
                    {FINANCE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <select 
                    value={finForm.accountId} 
                    onChange={e => setFinForm({...finForm, accountId: e.target.value as AccountType})}
                    className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3.5 py-3 rounded-2xl text-base font-medium outline-none text-[#1d1d1f]"
                  >
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>

                <input 
                  type="text" 
                  placeholder="Ghi chú giao dịch..." 
                  value={finForm.desc} 
                  onChange={e => setFinForm({...finForm, desc: e.target.value})}
                  className="w-full bg-[#f5f5f7] border border-black/[0.04] px-4 py-3 rounded-2xl text-base placeholder:text-sm outline-none text-[#1d1d1f] placeholder-[#6e6e73]/70"
                />

                <button 
                  onClick={handleAddFinance}
                  className="w-full py-3.5 bg-[#1d1d1f] hover:bg-black text-white font-semibold rounded-full text-xs active:scale-[0.98] transition-all shadow-sm"
                >
                  Lưu & Cập nhật ví
                </button>
              </div>
            )}

            {/* Finance History List */}
            <div className="space-y-2.5">
              {activeFinances.length === 0 ? (
                <p className="text-center text-xs text-[#6e6e73] py-6">Chưa có giao dịch shop nào</p>
              ) : (
                <>
                  <div className="bg-white rounded-2xl border border-black/[0.05] divide-y divide-black/[0.04] overflow-hidden">
                    {activeFinances.slice(0, shopFinanceLimit).map(f => {
                      const accName = f.accountId ? accounts.find(a => a.id === f.accountId)?.name : null;
                      return (
                        <div key={f.id} className="p-3.5 flex justify-between items-center gap-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold text-[#1d1d1f] text-xs truncate">{f.description}</p>
                            <p className="text-[11px] text-[#6e6e73] mt-0.5 truncate">
                              {f.category} · {new Date(f.date).toLocaleDateString('vi-VN')}
                              {accName ? ` · ${accName}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className={`font-semibold tabular-nums ${f.type === 'INCOME' ? 'text-[#34c759]' : 'text-[#ff3b30]'}`}>
                              {f.type === 'INCOME' ? '+' : '-'}{formatCurrency(f.amount)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleDeleteShopFinance(f)}
                              className="w-8 h-8 rounded-full flex items-center justify-center text-[#6e6e73] hover:text-[#ff3b30] hover:bg-[#ff3b30]/10 transition-colors"
                              title="Xoá giao dịch shop"
                            >
                              <span className="material-symbols-rounded text-sm">delete</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {activeFinances.length > shopFinanceLimit && (
                    <button
                      type="button"
                      onClick={() => setShopFinanceLimit(prev => prev + 20)}
                      className="w-full py-2.5 bg-white hover:bg-[#f5f5f7] border border-black/[0.06] rounded-2xl text-xs font-semibold text-[#0071e3] transition-all active:scale-[0.99]"
                    >
                      Xem thêm ({activeFinances.length - shopFinanceLimit} giao dịch nữa)
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Sub-view: Orders */}
        {shopView === 'orders' && (() => {
          const shopProducts = products.filter(p => p.shopId === activeShop);
          const requestedQtyByProduct = new Map<string, number>();
          ordItems.forEach(item => {
            if (!item.productId) return;
            const q = Math.max(1, parseInt(item.qty, 10) || 1);
            requestedQtyByProduct.set(item.productId, (requestedQtyByProduct.get(item.productId) || 0) + q);
          });

          const overstockList = Array.from(requestedQtyByProduct.entries())
            .map(([prodId, reqQty]) => {
              const prod = shopProducts.find(p => p.id === prodId);
              if (!prod) return null;
              const stock = Number(prod.stock || 0);
              return reqQty > stock ? { name: prod.name, reqQty, stock } : null;
            })
            .filter(Boolean) as { name: string; reqQty: number; stock: number }[];
          const hasOverstock = overstockList.length > 0;

          const itemsSubtotal = ordItems.reduce((sum, item) => {
            if (!item.productId) return sum;
            const prod = shopProducts.find(p => p.id === item.productId);
            const q = Math.max(1, parseInt(item.qty, 10) || 1);
            return sum + (Number(prod?.sellingPrice) || 0) * q;
          }, 0);
          const depositVal = ordForm.deposit ? parseSmartAmount(ordForm.deposit) : 0;
          const shippingVal = ordForm.shipping ? parseSmartAmount(ordForm.shipping) : 0;
          const voucherVal = ordForm.voucher ? parseSmartAmount(ordForm.voucher) : 0;
          const estimatedTotal = Math.max(0, itemsSubtotal + shippingVal - voucherVal);
          const estimatedRemaining = Math.max(0, estimatedTotal - depositVal);

          const ordQuery = orderSearch.trim().toLowerCase();
          const filteredOrders = orders
            .filter(o => o.shopId === activeShop)
            .filter(o => orderStatusFilter === 'ALL' || (o.status || 'Chưa Gửi Hàng') === orderStatusFilter)
            .filter(o => {
              if (!ordQuery) return true;
              const summary = getOrderItemsSummary(o).toLowerCase();
              return (
                (o.name || '').toLowerCase().includes(ordQuery) ||
                (o.phone || '').toLowerCase().includes(ordQuery) ||
                (o.address || '').toLowerCase().includes(ordQuery) ||
                summary.includes(ordQuery)
              );
            });

          return (
          <div className="space-y-4">
            <div className="flex justify-between items-center px-1">
              <p className="text-xs font-semibold text-[#6e6e73] uppercase">Đơn hàng ({orders.filter(o => o.shopId === activeShop).length})</p>
              <button 
                onClick={() => setOrderTab(orderTab === 'list' ? 'create' : 'list')}
                className="min-h-[38px] text-xs font-medium text-[#1d1d1f] bg-white border border-black/[0.08] px-3.5 py-1.5 rounded-full shadow-sm active:scale-95 transition-all"
              >
                {orderTab === 'list' ? '+ Tạo đơn' : 'Danh sách'}
              </button>
            </div>

            {orderTab === 'create' ? (
              <div className="bg-white rounded-3xl p-5 border border-black/[0.05] shadow-[0_4px_24px_rgba(0,0,0,0.02)] space-y-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6e6e73]">Thông tin đơn hàng mới</p>
                <div className="grid grid-cols-2 gap-2">
                  <input 
                    type="text" 
                    placeholder="Tên khách hàng *" 
                    value={ordForm.name} 
                    onChange={e => setOrdForm({...ordForm, name: e.target.value})}
                    className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3 py-2.5 rounded-xl text-base placeholder:text-xs outline-none text-[#1d1d1f]"
                  />
                  <select 
                    value={ordForm.channel} 
                    onChange={e => setOrdForm({...ordForm, channel: e.target.value})}
                    className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3 py-2.5 rounded-xl text-base outline-none text-[#1d1d1f]"
                  >
                    <option value="Shopee">Shopee</option>
                    <option value="Facebook">Facebook</option>
                    <option value="Instagram">Instagram</option>
                    <option value="Zalo">Zalo</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input 
                    type="tel"
                    inputMode="tel"
                    placeholder="Số điện thoại" 
                    value={ordForm.phone} 
                    onChange={e => setOrdForm({...ordForm, phone: e.target.value})}
                    className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3 py-2.5 rounded-xl text-base placeholder:text-xs outline-none text-[#1d1d1f]"
                  />
                  <input 
                    type="text" 
                    placeholder="Địa chỉ giao hàng" 
                    value={ordForm.address} 
                    onChange={e => setOrdForm({...ordForm, address: e.target.value})}
                    className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3 py-2.5 rounded-xl text-base placeholder:text-xs outline-none text-[#1d1d1f]"
                  />
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold text-[#6e6e73] uppercase">Sản phẩm bán</p>
                  {ordItems.map((it, idx) => {
                    const selectedProd = shopProducts.find(p => p.id === it.productId);
                    const totalReqForProd = it.productId ? (requestedQtyByProduct.get(it.productId) || 0) : 0;
                    const rowOverstock = selectedProd ? totalReqForProd > Number(selectedProd.stock || 0) : false;

                    return (
                      <div key={idx} className="space-y-1">
                        <div className="flex gap-2 items-center">
                          <select 
                            value={it.productId} 
                            onChange={e => setOrdItems(ordItems.map((x, i) => i === idx ? {...x, productId: e.target.value} : x))}
                            className={`flex-1 min-w-0 bg-[#f5f5f7] border px-3 py-2.5 rounded-xl text-base outline-none truncate ${
                              rowOverstock ? 'border-[#ff3b30] text-[#ff3b30]' : 'border-black/[0.04] text-[#1d1d1f]'
                            }`}
                          >
                            <option value="">-- Chọn sản phẩm --</option>
                            {shopProducts.map(p => (
                              <option key={p.id} value={p.id}>
                                {p.name} (Tồn: {p.stock}{Number(p.stock) <= 0 ? ' - Hết' : ''})
                              </option>
                            ))}
                          </select>
                          <input 
                            type="number" 
                            min={1}
                            placeholder="SL" 
                            value={it.qty} 
                            onChange={e => setOrdItems(ordItems.map((x, i) => i === idx ? {...x, qty: e.target.value} : x))}
                            className={`w-16 shrink-0 bg-[#f5f5f7] border px-2 py-2.5 rounded-xl text-base text-center outline-none tabular-nums ${
                              rowOverstock ? 'border-[#ff3b30] text-[#ff3b30] font-semibold' : 'border-black/[0.04] text-[#1d1d1f]'
                            }`}
                          />
                          {ordItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setOrdItems(ordItems.filter((_, i) => i !== idx))}
                              className="w-9 rounded-xl bg-[#f5f5f7] text-[#6e6e73] hover:text-[#ff3b30] flex items-center justify-center"
                              title="Bỏ dòng"
                            >
                              <span className="material-symbols-rounded text-base">close</span>
                            </button>
                          )}
                        </div>
                        {rowOverstock && selectedProd && (
                          <p className="text-[11px] font-semibold text-[#ff3b30] flex items-center gap-1 px-1">
                            <span className="material-symbols-rounded text-xs">error</span>
                            Vượt tồn kho: đặt {totalReqForProd} nhưng kho chỉ còn {selectedProd.stock}
                          </p>
                        )}
                      </div>
                    );
                  })}
                  <button 
                    type="button"
                    onClick={() => setOrdItems([...ordItems, { productId: '', qty: '1', price: '' }])}
                    className="text-xs font-medium text-[#0071e3] hover:underline py-1"
                  >
                    + Thêm sản phẩm
                  </button>
                </div>

                {/* Deposit, Shipping & Voucher Inputs */}
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div>
                    <label className="text-[11px] font-semibold text-[#6e6e73] block mb-1">Tiền cọc</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={ordForm.deposit}
                      onChange={e => setOrdForm({...ordForm, deposit: formatNumberInput(e.target.value)})}
                      className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3 py-2 rounded-xl text-base font-semibold outline-none tabular-nums text-[#1d1d1f]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#6e6e73] block mb-1">Phí ship</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={ordForm.shipping}
                      onChange={e => setOrdForm({...ordForm, shipping: formatNumberInput(e.target.value)})}
                      className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3 py-2 rounded-xl text-base font-semibold outline-none tabular-nums text-[#1d1d1f]"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#6e6e73] block mb-1">Voucher</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={ordForm.voucher}
                      onChange={e => setOrdForm({...ordForm, voucher: formatNumberInput(e.target.value)})}
                      className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3 py-2 rounded-xl text-base font-semibold outline-none tabular-nums text-[#1d1d1f]"
                    />
                  </div>
                </div>

                {/* Live Order Totals Preview */}
                {itemsSubtotal > 0 && (
                  <div className="bg-[#f5f5f7] rounded-2xl p-3 border border-black/[0.04] space-y-1 text-xs">
                    <div className="flex justify-between text-[#6e6e73]">
                      <span>Tổng tiền hàng</span>
                      <span className="font-medium text-[#1d1d1f] tabular-nums">{formatCurrency(itemsSubtotal)}</span>
                    </div>
                    <div className="flex justify-between font-semibold text-[#1d1d1f]">
                      <span>Còn cần thu (COD)</span>
                      <span className="text-[#0071e3] tabular-nums">{formatCurrency(estimatedRemaining)}</span>
                    </div>
                  </div>
                )}

                {hasOverstock && (
                  <div className="bg-[#fff2f0] border border-[#ffccc7] rounded-2xl p-3 flex items-center gap-2 text-xs text-[#cf1322] font-medium">
                    <span className="material-symbols-rounded text-base shrink-0">warning</span>
                    <span>Không thể tạo đơn vì có sản phẩm vượt quá tồn kho hiện tại.</span>
                  </div>
                )}

                <button 
                  type="button"
                  disabled={hasOverstock}
                  onClick={async () => {
                    if (!ordForm.name.trim()) {
                      showToast('Vui lòng nhập tên khách hàng', 'error');
                      return;
                    }
                    const selected = ordItems.filter(i => i.productId);
                    if (selected.length === 0) {
                      showToast('Vui lòng chọn ít nhất 1 sản phẩm', 'error');
                      return;
                    }
                    if (hasOverstock) {
                      showToast('Số lượng đặt vượt quá tồn kho hiện tại!', 'error');
                      return;
                    }
                    
                    setIsLoading(true);
                    try {
                      let subtotal = 0;
                      const detail = selected.map(i => {
                        const p = shopProducts.find(pp => pp.id === i.productId);
                        const q = Math.max(1, parseInt(i.qty, 10) || 1);
                        const price = Number(p?.sellingPrice) || 0;
                        subtotal += price * q;
                        return { productId: i.productId, qty: q, unitPrice: price };
                      });

                      const depositNum = ordForm.deposit ? parseSmartAmount(ordForm.deposit) : 0;
                      const shippingNum = ordForm.shipping ? parseSmartAmount(ordForm.shipping) : 0;
                      const voucherNum = ordForm.voucher ? parseSmartAmount(ordForm.voucher) : 0;
                      const totalAmt = Math.max(0, subtotal + shippingNum - voucherNum);
                      const netRev = Math.max(0, subtotal - voucherNum);

                      const newOrder = {
                        id: Date.now().toString(),
                        shopId: activeShop,
                        channel: ordForm.channel,
                        name: ordForm.name.trim(),
                        phone: ordForm.phone.trim(),
                        address: ordForm.address.trim(),
                        productId: JSON.stringify(detail),
                        qty: detail.reduce((s, d) => s + d.qty, 0),
                        deposit: depositNum,
                        shipping: shippingNum,
                        voucher: voucherNum,
                        paymentFee: 0,
                        status: 'Chưa Gửi Hàng',
                        paymentMethod: 'Đang Thanh Toán',
                        totalAmount: totalAmt,
                        netRevenue: netRev,
                        date: new Date().toISOString()
                      };

                      await supabaseService.addShopOrder(newOrder);

                      // Deduct stock for ordered products
                      const stockDeltaByProd = new Map<string, number>();
                      detail.forEach(d => {
                        stockDeltaByProd.set(d.productId, (stockDeltaByProd.get(d.productId) || 0) + d.qty);
                      });
                      const stockUpdates: Promise<any>[] = [];
                      const nextProducts = products.map(p => {
                        const usedQty = stockDeltaByProd.get(p.id);
                        if (!usedQty) return p;
                        const nextStock = Math.max(0, Number(p.stock || 0) - usedQty);
                        stockUpdates.push(supabaseService.updateShopProductStock(p.id, nextStock));
                        return { ...p, stock: nextStock };
                      });
                      if (stockUpdates.length > 0) {
                        await Promise.all(stockUpdates);
                        setProducts(nextProducts);
                      }

                      setOrders(prev => [newOrder, ...prev]);
                      setOrdForm({ ...ordForm, name: '', phone: '', address: '', deposit: '', shipping: '', voucher: '' });
                      setOrdItems([{ productId: '', qty: '1', price: '' }]);
                      setOrderTab('list');
                      showToast('Tạo đơn hàng thành công!', 'success');
                    } catch (e) {
                      showToast('Lỗi tạo đơn hàng', 'error');
                    } finally {
                      setIsLoading(false);
                    }
                  }}
                  className="w-full py-3.5 bg-[#1d1d1f] hover:bg-black text-white font-medium rounded-full text-xs active:scale-[0.98] transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Tạo đơn hàng
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Order Search & Status Filter */}
                <div className="bg-white rounded-2xl p-3 border border-black/[0.05] space-y-2.5 shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
                  <div className="bg-[#f5f5f7] rounded-xl px-3 py-2 flex items-center gap-2 border border-black/[0.04]">
                    <span className="material-symbols-rounded text-base text-[#6e6e73]">search</span>
                    <input
                      type="text"
                      value={orderSearch}
                      onChange={e => setOrderSearch(e.target.value)}
                      placeholder="Tìm tên khách, SĐT, địa chỉ hoặc sản phẩm..."
                      className="w-full bg-transparent text-base placeholder:text-xs font-medium text-[#1d1d1f] placeholder-[#6e6e73]/70 outline-none"
                    />
                    {orderSearch && (
                      <button
                        type="button"
                        onClick={() => setOrderSearch('')}
                        className="w-5 h-5 rounded-full bg-black/10 flex items-center justify-center text-[#1d1d1f]"
                        aria-label="Xoá tìm kiếm đơn"
                      >
                        <span className="material-symbols-rounded text-xs">close</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {(['ALL', ...ORDER_STATUSES] as const).map(st => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setOrderStatusFilter(st)}
                        className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all ${
                          orderStatusFilter === st
                            ? 'bg-[#1d1d1f] text-white shadow-xs'
                            : 'bg-[#f5f5f7] text-[#6e6e73] hover:text-[#1d1d1f]'
                        }`}
                      >
                        {st === 'ALL' ? 'Tất cả' : st}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredOrders.length === 0 ? (
                  <p className="text-center text-xs text-[#6e6e73] py-10">
                    {orders.filter(o => o.shopId === activeShop).length === 0
                      ? 'Chưa có đơn hàng nào'
                      : 'Không có đơn hàng khớp bộ lọc'}
                  </p>
                ) : (
                  filteredOrders.map(order => (
                    <div key={order.id} className="bg-white p-4 rounded-2xl border border-black/[0.05] text-xs space-y-2.5 shadow-[0_2px_12px_rgba(0,0,0,0.02)]">
                      <div className="flex justify-between items-start gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-[#1d1d1f] truncate">{order.name}</p>
                          <p className="text-[11px] text-[#6e6e73] mt-0.5">
                            {order.channel} · {new Date(order.date).toLocaleDateString('vi-VN')}
                            {order.phone ? ` · ${order.phone}` : ''}
                          </p>
                          {order.address && (
                            <p className="text-[11px] text-[#6e6e73] mt-0.5 truncate">{order.address}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-semibold text-sm text-[#1d1d1f] tabular-nums">
                            {formatCurrency(order.totalAmount || 0)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteOrder(order)}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[#6e6e73] hover:text-[#ff3b30] hover:bg-[#ff3b30]/10 transition-colors"
                            title="Xoá đơn hàng"
                          >
                            <span className="material-symbols-rounded text-sm">delete</span>
                          </button>
                        </div>
                      </div>

                      {/* Itemized Products */}
                      <p className="text-xs text-[#48484a] bg-[#f5f5f7] px-3 py-2 rounded-xl">
                        {getOrderItemsSummary(order)}
                      </p>

                      {(Number(order.deposit) > 0 || Number(order.shipping) > 0 || Number(order.voucher) > 0) && (
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[#6e6e73] px-0.5 tabular-nums">
                          {Number(order.deposit) > 0 && <span>Cọc: {formatCurrency(Number(order.deposit))}</span>}
                          {Number(order.deposit) > 0 && (
                            <span className="font-semibold text-[#0071e3]">
                              Còn thu: {formatCurrency(Math.max(0, Number(order.totalAmount || 0) - Number(order.deposit || 0)))}
                            </span>
                          )}
                          {Number(order.shipping) > 0 && <span>Ship: {formatCurrency(Number(order.shipping))}</span>}
                          {Number(order.voucher) > 0 && <span>Giảm: {formatCurrency(Number(order.voucher))}</span>}
                        </div>
                      )}

                      {/* Interactive Status Switcher (Unboxed Typographic Status) */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className={`text-xs font-semibold ${getOrderStatusTextStyle(order.status)}`}>
                          {order.status || 'Chưa Gửi Hàng'}
                        </span>
                        <select
                          value={order.status || 'Chưa Gửi Hàng'}
                          onChange={(e) => handleUpdateOrderStatus(order.id, e.target.value)}
                          aria-label={`Đổi trạng thái đơn ${order.name}`}
                          className="bg-[#f5f5f7] border border-black/[0.06] rounded-xl px-2.5 py-1.5 text-base font-semibold text-[#1d1d1f] outline-none cursor-pointer"
                        >
                          {ORDER_STATUSES.map(st => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
          );
        })()}

        {/* Sub-view: Inventory */}
        {shopView === 'inventory' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <p className="text-sm font-semibold text-[#1d1d1f]">
                Kho hàng ({products.filter(p => p.shopId === activeShop).length})
              </p>
              <button
                type="button"
                onClick={() => setShowShopInventoryForm((v) => !v)}
                className="min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white border border-black/[0.08] text-[#1d1d1f] shadow-xs active:scale-95 transition-all"
              >
                {showShopInventoryForm ? 'Đóng' : '+ Nhập hàng'}
              </button>
            </div>

            {showShopInventoryForm && (
              <div className="bg-white rounded-3xl p-5 border border-black/[0.05] shadow-[0_2px_20px_rgba(0,0,0,0.03)] space-y-3">
                <p className="text-xs font-semibold text-[#1d1d1f]">Nhập hàng mới</p>
                <input 
                  type="text" 
                  placeholder="Tên sản phẩm" 
                  value={invForm.name} 
                  onChange={e => setInvForm({...invForm, name: e.target.value})}
                  className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3.5 py-2.5 rounded-xl text-base placeholder:text-xs outline-none"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input 
                    type="text"
                    inputMode="numeric"
                    placeholder="Giá nhập gốc" 
                    value={invForm.originalPrice} 
                    onChange={e => setInvForm({...invForm, originalPrice: formatNumberInput(e.target.value)})}
                    className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3.5 py-2.5 rounded-xl text-base placeholder:text-xs outline-none tabular-nums"
                  />
                  <input 
                    type="text"
                    inputMode="numeric"
                    placeholder="Giá bán niêm yết" 
                    value={invForm.sellingPrice} 
                    onChange={e => setInvForm({...invForm, sellingPrice: formatNumberInput(e.target.value)})}
                    className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3.5 py-2.5 rounded-xl text-base placeholder:text-xs outline-none tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input 
                    type="number" 
                    min={0}
                    placeholder="Số lượng" 
                    value={invForm.stock} 
                    onChange={e => setInvForm({...invForm, stock: e.target.value})}
                    className="w-full bg-[#f5f5f7] border border-black/[0.04] px-3.5 py-2.5 rounded-xl text-base placeholder:text-xs outline-none tabular-nums"
                  />
                  <button 
                    type="button"
                    onClick={async () => {
                      if (!invForm.name.trim() || !invForm.originalPrice || !invForm.sellingPrice) {
                        showToast('Vui lòng nhập đầy đủ tên, giá nhập và giá bán', 'error');
                        return;
                      }
                      setIsLoading(true);
                      const newProd = {
                        id: Date.now().toString(),
                        shopId: activeShop,
                        name: invForm.name.trim(),
                        originalPrice: parseSmartAmount(invForm.originalPrice),
                        sellingPrice: parseSmartAmount(invForm.sellingPrice),
                        stock: Math.max(0, parseInt(invForm.stock, 10) || 0),
                        importDate: new Date().toISOString()
                      };
                      try {
                        await supabaseService.addShopProduct(newProd);
                        setProducts([newProd, ...products]);
                        setInvForm({ name: '', originalPrice: '', sellingPrice: '', stock: '1', date: new Date(), accountId: AccountType.MB });
                        setShowShopInventoryForm(false);
                        showToast('Đã thêm sản phẩm vào kho!', 'success');
                      } catch (e) {
                        showToast('Lỗi thêm sản phẩm', 'error');
                      } finally {
                        setIsLoading(false);
                      }
                    }}
                    className="w-full py-2.5 bg-[#1d1d1f] hover:bg-black text-white font-medium rounded-xl text-xs active:scale-[0.98] transition-all"
                  >
                    + Thêm kho
                  </button>
                </div>
              </div>
            )}

            {/* Product List with Quick Stock Adjust, Edit & Delete */}
            <div className="space-y-2">
              <div className="bg-white rounded-2xl border border-black/[0.05] divide-y divide-black/[0.04] overflow-hidden">
                {products.filter(p => p.shopId === activeShop).map(p => {
                  const isOut = Number(p.stock) <= 0;
                  const isLow = Number(p.stock) > 0 && Number(p.stock) <= 3;
                  return (
                    <div key={p.id} className="p-3.5 space-y-2.5 text-xs">
                      <div className="flex justify-between items-start gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-semibold text-[#1d1d1f]">{p.name}</p>
                            {isOut && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#ff3b30]">
                                <span className="material-symbols-rounded text-xs">error</span>
                                Hết hàng
                              </span>
                            )}
                            {isLow && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#b25e00]">
                                <span className="material-symbols-rounded text-xs">warning</span>
                                Sắp hết
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#6e6e73] mt-0.5 tabular-nums">
                            Vốn: {formatCurrency(p.originalPrice)} · Bán: {formatCurrency(p.sellingPrice)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenEditProduct(p)}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[#6e6e73] hover:text-[#1d1d1f] hover:bg-black/[0.04] transition-colors"
                            title="Sửa sản phẩm"
                          >
                            <span className="material-symbols-rounded text-sm">edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(p)}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[#6e6e73] hover:text-[#ff3b30] hover:bg-[#ff3b30]/10 transition-colors"
                            title="Xoá sản phẩm"
                          >
                            <span className="material-symbols-rounded text-sm">delete</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[11px] font-medium text-[#6e6e73]">Tồn kho hiện tại</span>
                        <div className="flex items-center gap-1.5 bg-[#f5f5f7] p-1 rounded-full border border-black/[0.04]">
                          <button
                            type="button"
                            onClick={() => handleAdjustProductStock(p, -1)}
                            disabled={p.stock <= 0}
                            className="w-7 h-7 rounded-full bg-white text-[#1d1d1f] font-bold flex items-center justify-center shadow-xs active:scale-95 disabled:opacity-40"
                            title="Giảm 1"
                          >
                            −
                          </button>
                          <span className="px-2.5 font-semibold text-xs text-[#1d1d1f] tabular-nums min-w-[36px] text-center">
                            {p.stock}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleAdjustProductStock(p, 1)}
                            className="w-7 h-7 rounded-full bg-white text-[#1d1d1f] font-bold flex items-center justify-center shadow-xs active:scale-95"
                            title="Nhập thêm 1"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  if (!isPinUnlocked) {
    return (
      <PinLockScreen
        mode="unlock"
        onSuccess={() => {
          setIsPinUnlocked(true);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#f5f5f7] font-sans text-[#1d1d1f] selection:bg-black/10">
      <main className="max-w-md mx-auto min-h-screen relative bg-[#f5f5f7] shadow-sm overflow-hidden px-4 pt-safe pb-safe">
        
        {/* Loading Overlay */}
        <AnimatePresence>
            {isLoading && (
                <motion.div 
                    initial={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.3 }}
                    className="fixed inset-0 bg-white/90 backdrop-blur-xl z-[100] flex flex-col items-center justify-center p-8"
                >
                    <div className="w-12 h-12 rounded-full border-2 border-black/15 border-t-black animate-spin mb-4"></div>
                    <p className="text-xs font-semibold tracking-wider uppercase text-[#86868b]">Mèo Finance</p>
                </motion.div>
            )}
        </AnimatePresence>
        
        {/* Non-blocking Offline / Sync Banner */}
        {offlineNotice && !isLoading && !configError && (
          <div className="mt-3 mb-1 bg-[#fff8e6] border border-[#ffd666] rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5 shadow-xs">
            <div className="flex items-center gap-2 text-xs text-[#ad6800] min-w-0">
              <span className="material-symbols-rounded text-base shrink-0">cloud_off</span>
              <span className="font-medium leading-snug">{offlineNotice}</span>
            </div>
            <button
              type="button"
              disabled={isRetryingSync}
              onClick={() => {
                setIsRetryingSync(true);
                loadDataFromServer();
              }}
              className="px-3 py-1.5 bg-[#1d1d1f] text-white text-[11px] font-semibold rounded-full shrink-0 active:scale-95 disabled:opacity-50"
            >
              {isRetryingSync ? 'Đang thử...' : 'Thử lại'}
            </button>
          </div>
        )}

        {/* Error State */}
        {configError && !isLoading && (
             <div className="fixed inset-0 bg-white z-[110] flex flex-col items-center justify-center p-8 text-center">
                <span className="material-symbols-rounded text-4xl text-[#ff3b30] mb-3">cloud_off</span>
                <h3 className="text-lg font-semibold text-[#1d1d1f] mb-1">Không thể tải dữ liệu</h3>
                <p className="text-xs text-[#6e6e73] mb-6">{configError}</p>
                <button 
                    onClick={() => {
                      setIsLoading(true);
                      loadDataFromServer();
                    }}
                    className="px-6 py-2.5 bg-[#1d1d1f] text-white font-medium rounded-full text-xs active:scale-95 transition-all"
                >
                    Thử lại
                </button>
             </div>
        )}

        {/* Tab Views */}
        <AnimatePresence mode="wait">
            {activeTab === 'home' && (
                <motion.div
                    key="home"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.15 }}
                >
                    {renderHome()}
                </motion.div>
            )}
            {activeTab === 'history' && (
                <motion.div
                    key="history"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.15 }}
                >
                    {renderHistory()}
                </motion.div>
            )}
            {activeTab === 'shop' && (
                <motion.div
                    key="shop"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.15 }}
                >
                    {renderShop()}
                </motion.div>
            )}
        </AnimatePresence>

        {/* Apple iOS Floating Bottom Dock (3 tabs: Ví tiền, Lịch sử, Cửa hàng) */}
        <div className="fixed bottom-5 left-0 right-0 z-40 px-4 pointer-events-none">
            <div className="bg-white/88 backdrop-blur-2xl px-2.5 py-1.5 rounded-full shadow-[0_12px_40px_rgba(0,0,0,0.08)] border border-black/[0.08] max-w-[296px] mx-auto flex justify-between items-center pointer-events-auto">
                <button 
                    onClick={() => setActiveTab('home')}
                    className={`flex-1 min-h-[44px] py-1.5 px-3 rounded-full flex flex-col items-center justify-center transition-all active:scale-95 duration-200 ${
                      activeTab === 'home' ? 'text-[#1d1d1f] bg-black/[0.06] font-semibold' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                    }`}
                >
                    <span className="material-symbols-rounded text-xl">account_balance_wallet</span>
                    <span className="text-[11px] mt-0.5 tracking-tight">Ví tiền</span>
                </button>

                <button 
                    onClick={() => setActiveTab('history')}
                    className={`flex-1 min-h-[44px] py-1.5 px-3 rounded-full flex flex-col items-center justify-center transition-all active:scale-95 duration-200 ${
                      activeTab === 'history' ? 'text-[#1d1d1f] bg-black/[0.06] font-semibold' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                    }`}
                >
                    <span className="material-symbols-rounded text-xl">receipt_long</span>
                    <span className="text-[11px] mt-0.5 tracking-tight">Lịch sử</span>
                </button>

                <button 
                    onClick={() => setActiveTab('shop')}
                    className={`flex-1 min-h-[44px] py-1.5 px-3 rounded-full flex flex-col items-center justify-center transition-all active:scale-95 duration-200 ${
                      activeTab === 'shop' ? 'text-[#1d1d1f] bg-black/[0.06] font-semibold' : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                    }`}
                >
                    <span className="material-symbols-rounded text-xl">storefront</span>
                    <span className="text-[11px] mt-0.5 tracking-tight">Cửa hàng</span>
                </button>
            </div>
        </div>

        {/* Transfer Modal with Amount Suggestions */}
        {showTransfer && (() => {
            const fromAccObj = accounts.find(a => a.id === transferFrom);
            const toAccObj = accounts.find(a => a.id === transferTo);
            const transferCandidates = accounts.filter(a => a.id !== AccountType.TET_SAVING);

            return (
              <div className="fixed inset-0 z-50 flex items-end justify-center">
                <div className="absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity" onClick={() => setShowTransfer(false)}></div>
                <div className="bg-white w-full max-w-md rounded-t-[32px] p-6 shadow-2xl relative z-10 pb-[calc(env(safe-area-inset-bottom)+2rem)] animate-slide-up border-t border-black/[0.06]">
                    <div className="w-10 h-1 bg-black/15 rounded-full mx-auto mb-4"></div>
                    
                    <div className="flex items-center justify-between mb-5">
                      <h3 className="text-lg font-semibold text-[#1d1d1f]">Chuyển tiền nội bộ</h3>
                      <button
                        type="button"
                        onClick={() => setShowTransfer(false)}
                        aria-label="Đóng chuyển tiền nội bộ"
                        className="w-9 h-9 rounded-full bg-[#f5f5f7] hover:bg-[#e8e8ed] flex items-center justify-center text-[#6e6e73] hover:text-[#1d1d1f] transition-colors"
                      >
                        <span className="material-symbols-rounded text-lg">close</span>
                      </button>
                    </div>
                    
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-3 bg-[#f5f5f7] p-3.5 rounded-2xl border border-black/[0.04]">
                            <div className="min-w-0">
                                <label className="text-[11px] text-[#6e6e73] font-semibold uppercase mb-1 block">Từ ví</label>
                                <select 
                                    value={transferFrom} 
                                    onChange={(e) => {
                                      const nextFrom = e.target.value as AccountType;
                                      setTransferFrom(nextFrom);
                                      if (nextFrom === transferTo) {
                                        const fallbackTo = transferCandidates.find(a => a.id !== nextFrom)?.id;
                                        if (fallbackTo) setTransferTo(fallbackTo as AccountType);
                                      }
                                    }}
                                    className="w-full bg-transparent font-semibold text-base text-[#1d1d1f] outline-none"
                                >
                                    {transferCandidates.map(acc => (
                                        <option key={acc.id} value={acc.id}>{acc.name}</option>
                                    ))}
                                </select>
                                {fromAccObj && (
                                  <p className="text-[11px] text-[#6e6e73] tabular-nums truncate mt-0.5">
                                    Số dư: {formatCurrency(fromAccObj.balance)}
                                  </p>
                                )}
                            </div>
                            <div className="text-right min-w-0">
                                <label className="text-[11px] text-[#6e6e73] font-semibold uppercase mb-1 block">Đến ví</label>
                                <select 
                                    value={transferTo} 
                                    onChange={(e) => setTransferTo(e.target.value as AccountType)}
                                    className="w-full bg-transparent font-semibold text-base text-[#0071e3] outline-none text-right"
                                >
                                    {transferCandidates.map(acc => (
                                        <option key={acc.id} value={acc.id} disabled={acc.id === transferFrom}>{acc.name}</option>
                                    ))}
                                </select>
                                {toAccObj && (
                                  <p className="text-[11px] text-[#6e6e73] tabular-nums truncate mt-0.5">
                                    Số dư: {formatCurrency(toAccObj.balance)}
                                  </p>
                                )}
                            </div>
                        </div>

                        <div>
                            <label className="text-xs font-semibold text-[#86868b] uppercase tracking-wider mb-1.5 block">Nhập số tiền</label>
                            <input 
                                type="text"
                                inputMode="numeric"
                                value={transferAmount}
                                onChange={(e) => setTransferAmount(formatNumberInput(e.target.value))}
                                placeholder="0"
                                className="w-full bg-[#f5f5f7] border border-black/[0.06] rounded-2xl px-4 py-3.5 text-2xl font-semibold text-[#1d1d1f] outline-none focus:border-[#1d1d1f] tabular-nums"
                            />
                            {/* Compact Suggestions in Transfer */}
                            <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar py-1 px-1 mt-2.5 flex-wrap">
                              {getAmountSuggestions(transferAmount).map((sugg) => (
                                <button
                                  key={sugg}
                                  type="button"
                                  onClick={() => setTransferAmount(formatNumberInput(sugg.toString()))}
                                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all active:scale-95 border tabular-nums ${
                                    parseSmartAmount(transferAmount) === sugg
                                      ? 'bg-[#1d1d1f] text-white border-[#1d1d1f] shadow-xs'
                                      : 'bg-[#f5f5f7] hover:bg-[#e8e8ed] text-[#48484a] border-black/[0.04]'
                                  }`}
                                >
                                  {formatCompactSuggestion(sugg)}
                                </button>
                              ))}
                            </div>
                        </div>

                        <button 
                            type="button"
                            onClick={handleTransfer}
                            disabled={!transferAmount || transferFrom === transferTo || isSubmittingTx}
                            className="w-full py-3.5 bg-[#1d1d1f] hover:bg-black text-white font-medium rounded-full text-sm active:scale-[0.98] transition-all disabled:opacity-40"
                        >
                            {isSubmittingTx ? 'Đang chuyển...' : 'Xác nhận chuyển'}
                        </button>
                    </div>
                </div>
              </div>
            );
        })()}

        {/* QR Scanner & Transfer Modal */}
        <QRScannerModal
            isOpen={showQRScanner}
            onClose={() => setShowQRScanner(false)}
            accounts={accounts}
            onLogTransaction={handleLogQRTransfer}
            getAmountSuggestions={getAmountSuggestions}
            formatCurrency={formatCurrency}
        />

        {/* Apple Pay Automation Guide Modal */}
        <ApplePayModal
            isOpen={showApplePayGuide}
            onClose={() => setShowApplePayGuide(false)}
        />

        {/* Bill Modal (Creation & History) */}
        {showBill && (
            <BillGenerator 
                transactions={transactions} 
                onClose={() => setShowBill(false)} 
                onSettle={handleSettleDebts}
            />
        )}
        {viewingBill && (
            <BillGenerator 
                transactions={viewingBill.transactions} 
                onClose={() => setViewingBill(null)} 
                onSettle={() => {}}
                isHistorical={true}
                historicalDate={viewingBill.date}
                historicalTotalPaid={viewingBill.totalPaid}
            />
        )}

        {/* Backup & Restore Modal */}
        <BackupRestoreModal
            isOpen={showBackupModal}
            onClose={() => setShowBackupModal(false)}
            accounts={accounts}
            transactions={transactions}
            products={products}
            combos={combos}
            orders={orders}
            shopFinances={shopFinances}
            onRestoreComplete={handleRestoreData}
            formatCurrency={formatCurrency}
        />

        {/* Wallet Detail Inspection Bottom Sheet */}
        <WalletDetailModal
            account={inspectingWallet}
            totalBalance={totalBalance}
            transactions={transactions}
            accounts={accounts}
            onClose={() => setInspectingWalletId(null)}
            onUpdateBalance={handleUpdateBalance}
            onTransferFromWallet={(accId) => {
              setInspectingWalletId(null);
              setTransferFrom(accId);
              const fallbackTo =
                accounts.find((a) => a.id !== accId && a.id !== AccountType.TET_SAVING)?.id ||
                AccountType.CASH;
              setTransferTo(fallbackTo as AccountType);
              setShowTransfer(true);
            }}
            onQuickExpenseOrTopUp={(accId) => {
              setInspectingWalletId(null);
              if (accId === AccountType.SAVING) {
                const defaultFrom =
                  accounts.find((a) => a.id === AccountType.MB)?.id || AccountType.CASH;
                setTransferFrom(defaultFrom as AccountType);
                setTransferTo(AccountType.SAVING);
                setShowTransfer(true);
              } else {
                setQaType(TransactionType.EXPENSE);
                setQaAccount(accId);
                setShowQuickAddSheet(true);
              }
            }}
            onViewHistoryForWallet={(accId) => {
              setInspectingWalletId(null);
              const hasMeTx = transactions.some(
                (t) =>
                  (t.accountId === accId || t.toAccountId === accId) &&
                  (t.splitType === SplitType.ME_ONLY ||
                    t.splitType === SplitType.SHARED ||
                    t.type === TransactionType.TRANSFER ||
                    t.type === TransactionType.INCOME) &&
                  t.type !== TransactionType.SETTLEMENT
              );
              const hasMeoTx = transactions.some(
                (t) =>
                  (t.accountId === accId || t.toAccountId === accId) &&
                  (t.splitType === SplitType.SHARED ||
                    t.splitType === SplitType.MEO_ONLY ||
                    t.splitType === SplitType.MEO_PAID) &&
                  t.type !== TransactionType.SETTLEMENT
              );
              setHistoryFilter(!hasMeTx && hasMeoTx ? 'MEO' : 'ME');
              setHistoryWalletFilter(accId);
              setHistoryDatePreset('ALL');
              setHistorySearch('');
              setShowHistoryFilters(true);
              setActiveTab('history');
            }}
            onEditTransaction={(tx) => {
              if (tx.type === TransactionType.SETTLEMENT) {
                setInspectingWalletId(null);
                handleViewBill(tx);
                return;
              }
              if (isLockedBySettlement(tx)) {
                showToast('Giao dịch đã quyết toán — hãy xoá Hoá đơn thanh toán trước nếu cần sửa.', 'error');
                return;
              }
              setInspectingWalletId(null);
              handleEditTransaction(tx);
            }}
        />

        {/* Quick Add Transaction Bottom Sheet (Apple Cash Style with Refined Live Split Readout) */}
        {showQuickAddSheet && (() => {
          const parsedQaAmount = parseSmartAmount(qaAmount);
          const selectedQaWallet = accounts.find((a) => a.id === qaAccount);
          const halfAmount = parsedQaAmount / 2;

          let leftLabel = '';
          let leftValue = '';
          let rightLabel = '';
          let rightValue = '';
          let rightTone = 'text-[#1d1d1f]';

          if (parsedQaAmount > 0) {
            if (qaType === TransactionType.INCOME) {
              leftLabel = 'Vào ví';
              leftValue = selectedQaWallet?.name || 'Ví';
              rightLabel = 'Nhận';
              rightValue = `+${formatCurrency(parsedQaAmount)}`;
              rightTone = 'text-[#1d7a34]';
            } else if (qaSplit === SplitType.SHARED) {
              leftLabel = 'Bạn';
              leftValue = formatCurrency(halfAmount);
              rightLabel = MEO_NAME;
              rightValue = `+${formatCurrency(halfAmount)}`;
              rightTone = 'text-[#0071e3]';
            } else if (qaSplit === SplitType.MEO_ONLY) {
              leftLabel = 'Tạm ứng';
              leftValue = '100%';
              rightLabel = MEO_NAME;
              rightValue = `+${formatCurrency(parsedQaAmount)}`;
              rightTone = 'text-[#1d1d1f]';
            } else if (qaSplit === SplitType.MEO_PAID) {
              leftLabel = 'Mèo trả';
              leftValue = 'Trực tiếp';
              rightLabel = 'Sổ nợ';
              rightValue = `-${formatCurrency(parsedQaAmount)}`;
              rightTone = 'text-[#1d7a34]';
            } else {
              leftLabel = 'Cá nhân';
              leftValue = formatCurrency(parsedQaAmount);
              rightLabel = MEO_NAME;
              rightValue = '0 ₫';
              rightTone = 'text-[#6e6e73]';
            }
          }

          return (
            <div className="fixed inset-0 z-50 flex items-end justify-center">
              <div
                className="absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity"
                onClick={() => setShowQuickAddSheet(false)}
              />
              <div className="bg-white w-full max-w-md max-h-[92vh] overflow-y-auto rounded-t-[32px] p-5 sm:p-6 shadow-2xl relative z-10 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] animate-slide-up border-t border-black/[0.06]">
                <div className="w-10 h-1 bg-black/15 rounded-full mx-auto mb-3.5" />

                {/* Header: Title + Non-zoom Date Trigger + Close */}
                <div className="flex items-center justify-between gap-2 mb-3.5">
                  <h3 className="text-base font-semibold tracking-tight text-[#1d1d1f]">
                    Ghi giao dịch
                  </h3>
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-[#f5f5f7] hover:bg-[#e8e8ed] border border-black/[0.05] px-3 h-[34px] shrink-0 transition-colors">
                      <span className="material-symbols-rounded text-sm text-[#0071e3] pointer-events-none">
                        calendar_today
                      </span>
                      <DatePicker
                        selected={qaDate}
                        onChange={(date: Date | null) => date && setQaDate(date)}
                        dateFormat="dd/MM/yyyy"
                        locale={vi}
                        formatWeekDay={formatShortWeekday}
                        popperPlacement="bottom-end"
                        wrapperClassName="!w-[78px] !inline-block"
                        customInput={
                          <DatePickerTriggerButton
                            className="w-[78px] text-xs font-semibold text-[#1d1d1f] outline-none bg-transparent cursor-pointer tabular-nums text-center"
                          />
                        }
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowQuickAddSheet(false)}
                      aria-label="Đóng ghi chép giao dịch"
                      className="w-9 h-9 rounded-full bg-[#f5f5f7] hover:bg-[#e8e8ed] flex items-center justify-center text-[#6e6e73] hover:text-[#1d1d1f] transition-colors"
                    >
                      <span className="material-symbols-rounded text-lg">close</span>
                    </button>
                  </div>
                </div>

                {/* Segmented Control: Chi tiêu | Thu nhập */}
                <div className="flex bg-[#f5f5f7] p-1 rounded-full mb-3.5">
                  <button
                    type="button"
                    onClick={() => setQaType(TransactionType.EXPENSE)}
                    className={`flex-1 py-2 rounded-full text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                      qaType === TransactionType.EXPENSE
                        ? 'text-[#1d1d1f] bg-white shadow-sm'
                        : 'text-[#6e6e73]'
                    }`}
                  >
                    <span className="material-symbols-rounded text-sm">arrow_upward</span>
                    Chi tiêu
                  </button>
                  <button
                    type="button"
                    onClick={() => setQaType(TransactionType.INCOME)}
                    className={`flex-1 py-2 rounded-full text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                      qaType === TransactionType.INCOME
                        ? 'text-[#1d7a34] bg-white shadow-sm'
                        : 'text-[#6e6e73]'
                    }`}
                  >
                    <span className="material-symbols-rounded text-sm">arrow_downward</span>
                    Thu nhập
                  </button>
                </div>

                {/* Apple Cash Hero Amount + Sleek Hairline Split Readout */}
                <div className="text-center py-1 mb-3">
                  <div className="inline-flex items-baseline justify-center">
                    <div className="inline-grid items-center justify-items-center">
                      <span
                        aria-hidden="true"
                        className="col-start-1 row-start-1 invisible whitespace-pre text-[44px] sm:text-[48px] leading-none font-bold tracking-tight tabular-nums px-0.5 max-w-[280px] overflow-hidden"
                      >
                        {qaAmount || '0'}
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        size={1}
                        value={qaAmount}
                        onChange={(e) => setQaAmount(formatNumberInput(e.target.value))}
                        placeholder="0"
                        className={`col-start-1 row-start-1 w-0 min-w-full max-w-[280px] text-[44px] sm:text-[48px] leading-none font-bold tracking-tight text-center outline-none bg-transparent placeholder-black/15 tabular-nums ${
                          qaType === TransactionType.INCOME ? 'text-[#1d7a34]' : 'text-[#1d1d1f]'
                        }`}
                      />
                    </div>
                    <span className="text-lg font-semibold text-[#6e6e73] ml-1.5">₫</span>
                  </div>

                  {parsedQaAmount > 0 && (
                    <div className="mt-2.5 flex justify-center">
                      <div className="inline-flex items-center gap-3 px-3.5 py-1.5 rounded-full bg-[#f5f5f7] border border-black/[0.04] text-[11.5px] tabular-nums">
                        <span className="text-[#6e6e73] font-medium">
                          {leftLabel}{' '}
                          <strong className="font-semibold text-[#1d1d1f]">{leftValue}</strong>
                        </span>
                        <span className="w-px h-3 bg-black/10" aria-hidden="true" />
                        <span className="text-[#6e6e73] font-medium">
                          {rightLabel}{' '}
                          <strong className={`font-semibold ${rightTone}`}>{rightValue}</strong>
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Compact Smart Amount Suggestions */}
                <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 px-0.5 flex-wrap mb-4">
                  {getAmountSuggestions(qaAmount).map((sugg) => (
                    <button
                      key={sugg}
                      type="button"
                      onClick={() => setQaAmount(formatNumberInput(sugg.toString()))}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all active:scale-95 border tabular-nums ${
                        parsedQaAmount === sugg
                          ? 'bg-[#1d1d1f] text-white border-[#1d1d1f] shadow-xs'
                          : 'bg-[#f5f5f7] hover:bg-[#e8e8ed] text-[#48484a] border-black/[0.04]'
                      }`}
                    >
                      {formatCompactSuggestion(sugg)}
                    </button>
                  ))}
                </div>

                {/* Description + Smart Suggestions */}
                <div className="space-y-3.5 mb-5">
                  <div className="space-y-2">
                    <div className="bg-[#f5f5f7] rounded-2xl px-3.5 py-2.5 flex items-center gap-2 border border-black/[0.03] focus-within:border-[#0071e3]/40 focus-within:bg-white transition-colors">
                      <span className="material-symbols-rounded text-[#6e6e73] text-base shrink-0">
                        edit_note
                      </span>
                      <input
                        type="text"
                        value={qaDesc}
                        onChange={(e) => setQaDesc(e.target.value)}
                        placeholder={
                          qaType === TransactionType.INCOME
                            ? 'Nguồn thu nhập (Lương, thưởng...)'
                            : 'Nội dung chi tiêu (Cà phê, đi chợ...)'
                        }
                        className="w-full text-base placeholder:text-sm font-medium text-[#1d1d1f] placeholder-[#6e6e73]/70 outline-none bg-transparent py-0.5"
                      />
                      {qaDesc && (
                        <button
                          type="button"
                          onClick={() => setQaDesc('')}
                          aria-label="Xoá nội dung"
                          className="w-7 h-7 rounded-full bg-black/[0.06] hover:bg-black/10 active:scale-90 flex items-center justify-center text-[#6e6e73] shrink-0 transition-all"
                        >
                          <span className="material-symbols-rounded text-sm">close</span>
                        </button>
                      )}
                    </div>

                    {visibleDescriptionSuggestions.length > 0 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 px-0.5">
                        {visibleDescriptionSuggestions.map((label) => {
                          const isSelected = qaDesc.trim().toLowerCase() === label.toLowerCase();
                          return (
                            <button
                              key={label}
                              type="button"
                              onClick={() => setQaDesc(label)}
                              className={`whitespace-nowrap shrink-0 min-h-[34px] px-3 py-1 rounded-full text-xs font-medium transition-all active:scale-95 border ${
                                isSelected
                                  ? 'bg-[#1d1d1f] text-white border-[#1d1d1f] shadow-xs'
                                  : 'bg-[#f5f5f7] hover:bg-[#e8e8ed] text-[#1d1d1f] border-black/[0.05]'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Synchronized Metallic Wallet Selection */}
                  <div>
                    <p className="text-xs font-medium text-[#6e6e73] mb-1.5 px-1">Ví thanh toán</p>
                    <div className="grid grid-cols-[1fr_1.25fr_1fr] gap-2">
                      {[AccountType.MB, AccountType.TCB, AccountType.CASH].map((type) => {
                        const acc = accounts.find((a) => a.id === type);
                        if (!acc) return null;
                        const isSelected = qaAccount === acc.id;
                        const walletTheme = getWalletVisualTheme(acc.id);
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => setQaAccount(acc.id as AccountType)}
                            className={`min-h-[44px] py-2 px-2 rounded-2xl text-xs font-semibold transition-all active:scale-[0.97] border flex items-center justify-center gap-1.5 whitespace-nowrap ${
                              isSelected
                                ? `${walletTheme.metallicBgClass} text-white border-white/25 shadow-sm`
                                : 'bg-[#f5f5f7] text-[#1d1d1f] border-black/[0.04] hover:border-black/10'
                            }`}
                          >
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${isSelected ? 'bg-white/90' : ''}`}
                              style={!isSelected ? { backgroundColor: walletTheme.accentHex } : undefined}
                            />
                            <span>{acc.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Split Options - Only for Expense */}
                  {qaType === TransactionType.EXPENSE && (
                    <div>
                      <p className="text-xs font-medium text-[#6e6e73] mb-1.5 px-1">
                        Phân bổ chi phí
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {SPLIT_OPTIONS.map((opt) => {
                          const isSelected = qaSplit === opt.id;
                          const subHint =
                            opt.id === SplitType.SHARED
                              ? 'Mèo chịu 50%'
                              : opt.id === SplitType.MEO_ONLY
                              ? 'Mèo chịu 100%'
                              : opt.id === SplitType.MEO_PAID
                              ? 'Trừ sổ nợ'
                              : 'Không chia';
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setQaSplit(opt.id as SplitType)}
                              className={`min-h-[48px] px-3 py-2 rounded-2xl border text-left flex items-center gap-2.5 transition-all active:scale-[0.98] ${
                                isSelected
                                  ? 'bg-[#0071e3]/10 border-[#0071e3] text-[#0071e3]'
                                  : 'bg-[#f5f5f7] border-transparent text-[#1d1d1f] hover:border-black/10'
                              }`}
                            >
                              <span className="material-symbols-rounded text-base shrink-0">
                                {opt.icon}
                              </span>
                              <div className="min-w-0">
                                <p className={`text-xs truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}>
                                  {opt.label}
                                </p>
                                <p className={`text-[10px] truncate ${isSelected ? 'text-[#0071e3]/80' : 'text-[#6e6e73]'}`}>
                                  {subHint}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleQuickAdd}
                  disabled={!qaAmount || !qaDesc.trim() || isSubmittingTx}
                  className={`w-full min-h-[50px] py-3 rounded-full font-semibold text-sm text-white shadow-sm active:scale-[0.98] transition-all flex items-center justify-center gap-2 ${
                    !qaAmount || !qaDesc.trim() || isSubmittingTx
                      ? 'bg-black/20 text-white/50 cursor-not-allowed'
                      : 'bg-[#1d1d1f] hover:bg-black text-white'
                  }`}
                >
                  <span className="material-symbols-rounded text-base">check</span>
                  <span>
                    {isSubmittingTx
                      ? 'Đang lưu...'
                      : `${
                          qaType === TransactionType.INCOME
                            ? 'Lưu thu nhập'
                            : qaSplit === SplitType.MEO_PAID
                            ? 'Xác nhận Mèo trả'
                            : 'Lưu chi tiêu'
                        }${parsedQaAmount > 0 ? ` · ${formatCurrency(parsedQaAmount)}` : ''}`}
                  </span>
                </button>
              </div>
            </div>
          );
        })()}

        {/* Unified Utilities Action Sheet (··· Menu) */}
        {showUtilitiesMenu && (
          <div className="fixed inset-0 z-50 flex items-end justify-center">
            <div
              className="absolute inset-0 bg-black/40 backdrop-blur-sm transition-opacity"
              onClick={() => setShowUtilitiesMenu(false)}
            />
            <div className="bg-white w-full max-w-md rounded-t-[32px] p-5 sm:p-6 shadow-2xl relative z-10 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] animate-slide-up border-t border-black/[0.06] space-y-4">
              <div className="w-10 h-1 bg-black/15 rounded-full mx-auto" />
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold tracking-tight text-[#1d1d1f]">Tiện ích</h3>
                <button
                  type="button"
                  onClick={() => setShowUtilitiesMenu(false)}
                  aria-label="Đóng menu tiện ích"
                  className="w-9 h-9 rounded-full bg-[#f5f5f7] hover:bg-[#e8e8ed] flex items-center justify-center text-[#6e6e73]"
                >
                  <span className="material-symbols-rounded text-lg">close</span>
                </button>
              </div>

              <div className="bg-[#f5f5f7] rounded-2xl border border-black/[0.04] divide-y divide-black/[0.05] overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setShowUtilitiesMenu(false);
                    setShowPinSettings(true);
                  }}
                  className="w-full min-h-[56px] px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-black/[0.03] transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-white border border-black/[0.05] flex items-center justify-center text-[#1d1d1f]">
                      <span className="material-symbols-rounded text-lg">lock</span>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#1d1d1f]">Bảo mật Face ID & Mã PIN</p>
                      <p className="text-xs text-[#6e6e73]">Quản lý khoá sinh trắc học và đổi PIN</p>
                    </div>
                  </div>
                  <span className="material-symbols-rounded text-lg text-[#86868b]">chevron_right</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowUtilitiesMenu(false);
                    setShowBackupModal(true);
                  }}
                  className="w-full min-h-[56px] px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-black/[0.03] transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-white border border-black/[0.05] flex items-center justify-center text-[#1d7a34]">
                      <span className="material-symbols-rounded text-lg">cloud_sync</span>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#1d1d1f]">Sao lưu & Phục hồi</p>
                      <p className="text-xs text-[#6e6e73]">Xuất hoặc khôi phục dữ liệu JSON</p>
                    </div>
                  </div>
                  <span className="material-symbols-rounded text-lg text-[#86868b]">chevron_right</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowUtilitiesMenu(false);
                    setShowApplePayGuide(true);
                  }}
                  className="w-full min-h-[56px] px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-black/[0.03] transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-white border border-black/[0.05] flex items-center justify-center text-[#0071e3]">
                      <span className="material-symbols-rounded text-lg">contactless</span>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#1d1d1f]">Tự động hoá Apple Pay</p>
                      <p className="text-xs text-[#6e6e73]">Phím tắt ghi chi tiêu khi chạm thanh toán</p>
                    </div>
                  </div>
                  <span className="material-symbols-rounded text-lg text-[#86868b]">chevron_right</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowUtilitiesMenu(false);
                    setIsPinUnlocked(false);
                  }}
                  className="w-full min-h-[56px] px-4 py-3 text-left flex items-center justify-between gap-3 hover:bg-black/[0.03] transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-white border border-black/[0.05] flex items-center justify-center text-[#ff3b30]">
                      <span className="material-symbols-rounded text-lg">verified_user</span>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#1d1d1f]">Khoá ứng dụng ngay</p>
                      <p className="text-xs text-[#6e6e73]">Yêu cầu Face ID hoặc Mã PIN để mở lại</p>
                    </div>
                  </div>
                  <span className="material-symbols-rounded text-lg text-[#86868b]">chevron_right</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delete Modal */}
        {deletingTx && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setDeletingTx(null)}></div>
                <div className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl relative z-10 text-center border border-black/[0.06]">
                    <div className="w-12 h-12 rounded-full bg-[#ff3b30]/10 text-[#ff3b30] flex items-center justify-center mb-3 mx-auto">
                        <span className="material-symbols-rounded text-2xl">delete</span>
                    </div>
                    <h3 className="text-base font-semibold text-[#1d1d1f] mb-1">Xoá giao dịch?</h3>
                    <p className="text-xs text-[#86868b] mb-6">"{deletingTx.description}" sẽ được xoá và số dư ví sẽ được hoàn lại.</p>
                    <div className="flex gap-2">
                        <button 
                            onClick={() => setDeletingTx(null)}
                            className="flex-1 py-2.5 bg-[#f5f5f7] text-[#1d1d1f] font-medium rounded-full text-xs"
                        >
                            Hủy
                        </button>
                        <button 
                            type="button"
                            onClick={confirmDelete}
                            disabled={isSubmittingTx}
                            className="flex-1 py-2.5 bg-[#ff3b30] text-white font-medium rounded-full text-xs shadow-sm disabled:opacity-50"
                        >
                            {isSubmittingTx ? 'Đang xoá...' : 'Xoá ngay'}
                        </button>
                    </div>
                </div>
            </div>
        )}

        {/* Edit Transaction Modal with Wallet, SplitType, Suggestions & Apple DatePicker */}
        {editingTx && (
            <div className="fixed inset-0 z-50 flex items-end justify-center">
                <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setEditingTx(null)}></div>
                <div className="bg-white w-full max-w-md max-h-[90vh] overflow-y-auto rounded-t-[32px] p-6 shadow-2xl relative z-10 pb-[calc(env(safe-area-inset-bottom)+2rem)] animate-slide-up border-t border-black/[0.06]">
                    <div className="w-10 h-1 bg-black/15 rounded-full mx-auto mb-4"></div>
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-base font-semibold text-[#1d1d1f]">Chỉnh sửa giao dịch</h3>
                      <button
                        type="button"
                        onClick={() => setEditingTx(null)}
                        aria-label="Đóng chỉnh sửa giao dịch"
                        className="w-9 h-9 rounded-full bg-[#f5f5f7] hover:bg-[#e8e8ed] flex items-center justify-center text-[#6e6e73] hover:text-[#1d1d1f] transition-colors"
                      >
                        <span className="material-symbols-rounded text-lg">close</span>
                      </button>
                    </div>
                    
                    <div className="space-y-4">
                        <div>
                            <label className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1 block">Số tiền</label>
                            <input 
                                type="text"
                                inputMode="numeric"
                                value={editAmount}
                                onChange={(e) => setEditAmount(formatNumberInput(e.target.value))}
                                disabled={editingTx.type === TransactionType.TRANSFER}
                                className="w-full bg-[#f5f5f7] border border-black/[0.06] rounded-2xl px-4 py-3 text-xl font-semibold text-[#1d1d1f] outline-none tabular-nums disabled:opacity-60"
                            />
                            {/* Compact Suggestions in Edit */}
                            {editingTx.type !== TransactionType.TRANSFER && (
                              <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar py-1 px-1 mt-2 flex-wrap">
                                {getAmountSuggestions(editAmount).map((sugg) => (
                                  <button
                                    key={sugg}
                                    type="button"
                                    onClick={() => setEditAmount(formatNumberInput(sugg.toString()))}
                                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all active:scale-95 border tabular-nums ${
                                      parseSmartAmount(editAmount) === sugg
                                        ? 'bg-[#1d1d1f] text-white border-[#1d1d1f] shadow-xs'
                                        : 'bg-[#f5f5f7] hover:bg-[#e8e8ed] text-[#48484a] border-black/[0.04]'
                                    }`}
                                  >
                                    {formatCompactSuggestion(sugg)}
                                  </button>
                                ))}
                              </div>
                            )}
                        </div>

                        <div>
                            <label className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1 block">Nội dung</label>
                            <input 
                                type="text"
                                value={editDesc}
                                onChange={(e) => setEditDesc(e.target.value)}
                                className="w-full bg-[#f5f5f7] border border-black/[0.06] rounded-2xl px-4 py-3 text-base placeholder:text-sm font-medium text-[#1d1d1f] outline-none"
                            />
                        </div>

                        {/* Wallet Selector */}
                        {editingTx.type !== TransactionType.TRANSFER && editingTx.type !== TransactionType.SETTLEMENT && (
                          <div>
                            <label className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1.5 block">Ví thanh toán</label>
                            <div className="grid grid-cols-2 gap-2">
                              {accounts.filter(a => a.id !== AccountType.TET_SAVING).map(acc => {
                                const isSelected = editAccountId === acc.id;
                                return (
                                  <button
                                    key={acc.id}
                                    type="button"
                                    onClick={() => setEditAccountId(acc.id as AccountType)}
                                    className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium border text-left flex items-center justify-between transition-all ${
                                      isSelected
                                        ? 'bg-[#1d1d1f] text-white border-[#1d1d1f] shadow-xs'
                                        : 'bg-[#f5f5f7] text-[#1d1d1f] border-transparent hover:border-black/10'
                                    }`}
                                  >
                                    <span className="truncate">{acc.name}</span>
                                    {isSelected && <span className="material-symbols-rounded text-sm shrink-0">check</span>}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Split Type Selector (Expense only when not yet settled) */}
                        {editingTx.type === TransactionType.EXPENSE && !editingTx.isSettled && (
                          <div>
                            <label className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1.5 block">Loại chia tiền</label>
                            <div className="grid grid-cols-2 gap-2">
                              {SPLIT_OPTIONS.map(opt => {
                                const isSelected = editSplitType === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setEditSplitType(opt.id as SplitType)}
                                    className={`min-h-[40px] p-2.5 rounded-xl text-xs font-medium border text-left flex items-center gap-2 transition-all ${
                                      isSelected
                                        ? 'bg-[#0071e3]/10 border-[#0071e3] text-[#0071e3] font-semibold'
                                        : 'bg-[#f5f5f7] border-transparent text-[#1d1d1f] hover:border-black/10'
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

                        <div>
                            <label className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1 block">Ngày giao dịch</label>
                            <div className="bg-[#f5f5f7] border border-black/[0.06] rounded-2xl px-4 py-3 flex items-center gap-2">
                              <span className="material-symbols-rounded text-base text-[#6e6e73]">calendar_today</span>
                              <DatePicker
                                selected={editDate}
                                onChange={(date: Date | null) => date && setEditDate(date)}
                                dateFormat="dd/MM/yyyy"
                                locale={vi}
                                formatWeekDay={formatShortWeekday}
                                wrapperClassName="flex-1"
                                customInput={
                                  <DatePickerTriggerButton
                                    className="w-full text-left text-sm font-medium text-[#1d1d1f] bg-transparent outline-none cursor-pointer"
                                  />
                                }
                              />
                            </div>
                        </div>

                        <div className="flex gap-2 pt-2">
                            <button 
                                type="button"
                                onClick={() => setEditingTx(null)}
                                className="flex-1 py-3 bg-[#f5f5f7] text-[#1d1d1f] font-medium rounded-full text-xs"
                            >
                                Hủy
                            </button>
                            <button 
                                type="button"
                                onClick={confirmEdit}
                                disabled={isSubmittingTx}
                                className="flex-1 py-3 bg-[#1d1d1f] text-white font-medium rounded-full text-xs shadow-sm disabled:opacity-50"
                            >
                                {isSubmittingTx ? 'Đang lưu...' : 'Lưu thay đổi'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        )}

        {/* Edit Shop Product Modal */}
        {editingProduct && (
          <div className="fixed inset-0 z-50 flex items-end justify-center">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setEditingProduct(null)}></div>
            <div className="bg-white w-full max-w-md rounded-t-[32px] p-6 shadow-2xl relative z-10 pb-[calc(env(safe-area-inset-bottom)+2rem)] animate-slide-up border-t border-black/[0.06] space-y-4">
              <div className="w-10 h-1 bg-black/15 rounded-full mx-auto mb-2"></div>
              <h3 className="text-base font-semibold text-[#1d1d1f]">Chỉnh sửa sản phẩm kho</h3>

              <div className="space-y-3">
                <div>
                  <label className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1 block">Tên sản phẩm</label>
                  <input
                    type="text"
                    value={editProdForm.name}
                    onChange={(e) => setEditProdForm({ ...editProdForm, name: e.target.value })}
                    className="w-full bg-[#f5f5f7] border border-black/[0.06] rounded-2xl px-4 py-3 text-base placeholder:text-sm font-medium text-[#1d1d1f] outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1 block">Giá nhập gốc</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editProdForm.originalPrice}
                      onChange={(e) => setEditProdForm({ ...editProdForm, originalPrice: formatNumberInput(e.target.value) })}
                      className="w-full bg-[#f5f5f7] border border-black/[0.06] rounded-2xl px-3.5 py-2.5 text-base font-semibold text-[#1d1d1f] outline-none tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1 block">Giá bán</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={editProdForm.sellingPrice}
                      onChange={(e) => setEditProdForm({ ...editProdForm, sellingPrice: formatNumberInput(e.target.value) })}
                      className="w-full bg-[#f5f5f7] border border-black/[0.06] rounded-2xl px-3.5 py-2.5 text-base font-semibold text-[#1d1d1f] outline-none tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#6e6e73] uppercase tracking-wider mb-1 block">Số lượng tồn kho</label>
                  <input
                    type="number"
                    min={0}
                    value={editProdForm.stock}
                    onChange={(e) => setEditProdForm({ ...editProdForm, stock: e.target.value })}
                    className="w-full bg-[#f5f5f7] border border-black/[0.06] rounded-2xl px-4 py-2.5 text-base font-semibold text-[#1d1d1f] outline-none tabular-nums"
                  />
                </div>
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="flex-1 py-3 bg-[#f5f5f7] text-[#1d1d1f] font-medium rounded-full text-xs"
                >
                  Huỷ
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!editProdForm.name.trim()) {
                      showToast('Tên sản phẩm không được để trống', 'error');
                      return;
                    }
                    const updatedFields = {
                      name: editProdForm.name.trim(),
                      originalPrice: parseSmartAmount(editProdForm.originalPrice),
                      sellingPrice: parseSmartAmount(editProdForm.sellingPrice),
                      stock: Math.max(0, parseInt(editProdForm.stock, 10) || 0)
                    };
                    try {
                      await supabaseService.updateShopProduct(editingProduct.id, updatedFields);
                      setProducts(prev => prev.map(p => p.id === editingProduct.id ? { ...p, ...updatedFields } : p));
                      setEditingProduct(null);
                      showToast('Đã cập nhật thông tin sản phẩm', 'success');
                    } catch (e) {
                      showToast('Lỗi cập nhật sản phẩm', 'error');
                    }
                  }}
                  className="flex-1 py-3 bg-[#1d1d1f] text-white font-medium rounded-full text-xs shadow-sm"
                >
                  Lưu thay đổi
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PIN & Face ID Security Settings Bottom Sheet */}
        {showPinSettings && (
          <div className="fixed inset-0 z-50 flex items-end justify-center">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setShowPinSettings(false)}></div>
            <div className="bg-white w-full max-w-md rounded-t-[32px] p-6 shadow-2xl relative z-10 pb-[calc(env(safe-area-inset-bottom)+2rem)] animate-slide-up border-t border-black/[0.06] space-y-4">
              <div className="w-10 h-1 bg-black/15 rounded-full mx-auto mb-2"></div>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#f5f5f7] flex items-center justify-center text-[#1d1d1f]">
                  <span className="material-symbols-rounded text-xl">verified_user</span>
                </div>
                <div>
                  <h3 className="text-base font-semibold text-[#1d1d1f]">Bảo mật Face ID & Mã PIN</h3>
                  <p className="text-xs text-[#6e6e73]">Ưu tiên Face ID · Tự chuyển sang Mã PIN nếu không dùng được</p>
                </div>
              </div>

              {/* Face ID Status & Toggle Card */}
              <div className="bg-[#f5f5f7] rounded-2xl p-3.5 border border-black/[0.04] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    biometricEnabled && biometricSupport.supported
                      ? 'bg-[#0071e3]/15 text-[#0071e3]'
                      : 'bg-white text-[#6e6e73]'
                  }`}>
                    <span className="material-symbols-rounded text-xl">face</span>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1d1d1f]">Mở khoá bằng Face ID</p>
                    <p className="text-[11px] text-[#6e6e73] leading-snug">
                      {!biometricSupport.supported
                        ? (biometricSupport.reason || 'Chưa khả dụng trên trình duyệt này')
                        : biometricEnabled
                        ? 'Đang bật · Dự phòng bằng Mã PIN 4 số'
                        : 'Đang tắt · Mở khoá bằng Mã PIN 4 số'}
                    </p>
                  </div>
                </div>
                {biometricSupport.supported && (
                  <button
                    type="button"
                    disabled={isTogglingBiometric}
                    onClick={async () => {
                      if (biometricEnabled) {
                        clearBiometricEnrollment();
                        setBiometricEnabled(false);
                        showToast('Đã tắt Face ID — sử dụng Mã PIN 4 số', 'success');
                        return;
                      }
                      setIsTogglingBiometric(true);
                      try {
                        const res = await enrollBiometric();
                        if (res.ok) {
                          setBiometricEnabled(true);
                          showToast('Đã kích hoạt mở khoá bằng Face ID!', 'success');
                        } else {
                          showToast(res.message || 'Không thể kích hoạt Face ID. Vui lòng dùng Mã PIN.', 'error');
                        }
                      } finally {
                        setIsTogglingBiometric(false);
                      }
                    }}
                    className={`shrink-0 px-3.5 py-2 rounded-full text-[11px] font-semibold transition-all active:scale-95 disabled:opacity-50 ${
                      biometricEnabled
                        ? 'bg-white text-[#ff3b30] border border-[#ff3b30]/20 hover:bg-[#ff3b30]/5'
                        : 'bg-[#0071e3] text-white shadow-xs hover:bg-[#0062c4]'
                    }`}
                  >
                    {isTogglingBiometric ? 'Đang xử lý...' : biometricEnabled ? 'Tắt' : 'Bật Face ID'}
                  </button>
                )}
              </div>

              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowPinSettings(false);
                    setIsPinUnlocked(false);
                  }}
                  className="w-full py-3.5 px-4 bg-[#1d1d1f] hover:bg-black text-white font-medium rounded-2xl text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
                >
                  <span className="material-symbols-rounded text-base">lock</span>
                  <span>Khoá ứng dụng ngay</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowPinSettings(false);
                    setShowChangePinModal(true);
                  }}
                  className="w-full py-3.5 px-4 bg-[#f5f5f7] hover:bg-[#e8e8ed] text-[#1d1d1f] font-semibold rounded-2xl text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
                >
                  <span className="material-symbols-rounded text-base">pin</span>
                  <span>Đổi Mã PIN 4 số</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowPinSettings(false)}
                  className="w-full py-3 text-[#6e6e73] font-medium text-xs"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Change PIN Fullscreen Modal */}
        {showChangePinModal && (
          <PinLockScreen
            mode="change"
            onSuccess={() => {
              setShowChangePinModal(false);
              showToast('Đã cập nhật Mã PIN 4 số mới', 'success');
            }}
            onCancel={() => setShowChangePinModal(false)}
          />
        )}

        {/* Unified Apple Confirm Dialog (replaces window.confirm) */}
        {confirmDialog && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={() => setConfirmDialog(null)}></div>
            <div className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl relative z-10 text-center border border-black/[0.06]">
              <div className={`w-12 h-12 rounded-full flex items-center justify-center mb-3 mx-auto ${
                confirmDialog.destructive ? 'bg-[#ff3b30]/10 text-[#ff3b30]' : 'bg-[#0071e3]/10 text-[#0071e3]'
              }`}>
                <span className="material-symbols-rounded text-2xl">
                  {confirmDialog.destructive ? 'delete' : 'help'}
                </span>
              </div>
              <h3 className="text-base font-semibold text-[#1d1d1f] mb-1">{confirmDialog.title}</h3>
              <p className="text-xs text-[#6e6e73] leading-relaxed mb-6">{confirmDialog.message}</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDialog(null)}
                  className="flex-1 min-h-[42px] py-2.5 bg-[#f5f5f7] text-[#1d1d1f] font-medium rounded-full text-xs"
                >
                  Huỷ
                </button>
                <button
                  type="button"
                  onClick={confirmDialog.onConfirm}
                  className={`flex-1 min-h-[42px] py-2.5 text-white font-medium rounded-full text-xs shadow-sm ${
                    confirmDialog.destructive ? 'bg-[#ff3b30]' : 'bg-[#1d1d1f]'
                  }`}
                >
                  {confirmDialog.confirmLabel || 'Xác nhận'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Apple Floating Toast (replaces window.alert) */}
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className="fixed top-4 left-0 right-0 z-[90] flex justify-center px-4 pointer-events-none"
            >
              <div className="bg-white/95 backdrop-blur-xl border border-black/[0.08] shadow-[0_10px_30px_rgba(0,0,0,0.12)] rounded-full px-4 py-2.5 flex items-center gap-2 max-w-sm pointer-events-auto">
                <span className={`material-symbols-rounded text-base ${
                  toast.type === 'success' ? 'text-[#34c759]' : toast.type === 'error' ? 'text-[#ff3b30]' : 'text-[#0071e3]'
                }`}>
                  {toast.type === 'success' ? 'check_circle' : toast.type === 'error' ? 'error' : 'info'}
                </span>
                <span className="text-xs font-semibold text-[#1d1d1f]">{toast.message}</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
