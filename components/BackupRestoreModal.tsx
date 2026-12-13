import React, { useState, useRef, useEffect } from 'react';
import { Account, Transaction, ShopProduct, ShopOrder } from '../types';

interface BackupPayload {
  version: string;
  appName: string;
  exportedAt: string;
  summary: {
    totalAccounts: number;
    totalTransactions: number;
    totalBalance: number;
    totalProducts: number;
    totalCombos: number;
    totalOrders: number;
    totalFinances: number;
  };
  data: {
    accounts: Account[];
    transactions: Transaction[];
    products: ShopProduct[];
    combos: any[];
    orders: ShopOrder[];
    shopFinances: any[];
  };
}

interface BackupRestoreModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  transactions: Transaction[];
  products: ShopProduct[];
  combos: any[];
  orders: ShopOrder[];
  shopFinances: any[];
  onRestoreComplete: (restoredData: {
    accounts: Account[];
    transactions: Transaction[];
    products: ShopProduct[];
    combos: any[];
    orders: ShopOrder[];
    shopFinances: any[];
  }, mode: 'replace' | 'merge') => Promise<void>;
  formatCurrency: (amount: number) => string;
}

export const BackupRestoreModal: React.FC<BackupRestoreModalProps> = ({
  isOpen,
  onClose,
  accounts,
  transactions,
  products,
  combos,
  orders,
  shopFinances,
  onRestoreComplete,
  formatCurrency
}) => {
  const [activeTab, setActiveTab] = useState<'backup' | 'restore'>('backup');
  const [isExporting, setIsExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [copiedJSON, setCopiedJSON] = useState(false);
  const [lastLocalBackupTime, setLastLocalBackupTime] = useState<string | null>(null);

  // Restore states
  const [importedFile, setImportedFile] = useState<File | null>(null);
  const [parsedBackup, setParsedBackup] = useState<BackupPayload | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [restoreMode, setRestoreMode] = useState<'replace' | 'merge'>('replace');
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreSuccess, setRestoreSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingRestoreTarget, setPendingRestoreTarget] = useState<BackupPayload | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const totalBalance = accounts.reduce((sum, a) => sum + (Number(a.balance) || 0), 0);

  // Read latest local backup time on mount
  useEffect(() => {
    if (isOpen) {
      const storedTime = localStorage.getItem('meo_finance_latest_backup_time');
      setLastLocalBackupTime(storedTime);
      setRestoreSuccess(null);
      setParseError(null);
      setActionError(null);
      setPendingRestoreTarget(null);
      setImportedFile(null);
      setParsedBackup(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  // Build current backup payload
  const createBackupPayload = (): BackupPayload => {
    return {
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
  };

  // 1-Click Backup Download
  const handleDownloadBackup = async () => {
    setIsExporting(true);
    setExportSuccess(false);

    try {
      const payload = createBackupPayload();
      const jsonString = JSON.stringify(payload, null, 2);
      const now = new Date();
      const dateStr = now.toISOString().slice(0, 10);
      const timeStr = `${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}`;
      const fileName = `MeoFinance_Backup_${dateStr}_${timeStr}.json`;

      // Save local snapshot automatically
      try {
        localStorage.setItem('meo_finance_latest_backup', jsonString);
        localStorage.setItem('meo_finance_latest_backup_time', now.toISOString());
        setLastLocalBackupTime(now.toISOString());
      } catch (localErr) {
        console.warn('Local storage snapshot error:', localErr);
      }

      const blob = new Blob([jsonString], { type: 'application/json' });
      const file = new File([blob], fileName, { type: 'application/json' });

      // iOS Safari / Mobile Web Share API support
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: `Sao lưu Me & Mèo Finance (${dateStr})`,
            text: `Tệp sao lưu toàn bộ dữ liệu Me & Mèo Finance`
          });
          setExportSuccess(true);
          setTimeout(() => setExportSuccess(false), 5000);
          return;
        } catch (shareErr) {
          console.log('Share dismissed or cancelled:', shareErr);
        }
      }

      // Standard browser download
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);

      setExportSuccess(true);
      setTimeout(() => setExportSuccess(false), 5000);
    } catch (err) {
      console.error('Backup export failed:', err);
      setActionError('Không thể tạo tệp sao lưu. Vui lòng thử lại.');
    } finally {
      setIsExporting(false);
    }
  };

  // Copy JSON Text to Clipboard
  const handleCopyJSON = async () => {
    setActionError(null);
    try {
      const payload = createBackupPayload();
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedJSON(true);
      setTimeout(() => setCopiedJSON(false), 3000);
    } catch {
      setActionError('Không thể sao chép văn bản JSON vào bộ nhớ tạm.');
    }
  };

  // Handle File Input Change
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImportedFile(file);
    setParseError(null);
    setParsedBackup(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const parsed = JSON.parse(text);

        // Sanity validation: must have data object with transactions or accounts
        if (!parsed || typeof parsed !== 'object' || !parsed.data) {
          throw new Error('Định dạng tệp sao lưu không hợp lệ (Thiếu trường data).');
        }

        if (!Array.isArray(parsed.data.accounts) && !Array.isArray(parsed.data.transactions)) {
          throw new Error('Tệp không chứa dữ liệu tài khoản hoặc giao dịch hợp lệ.');
        }

        setParsedBackup(parsed as BackupPayload);
      } catch (err: any) {
        console.error('Error parsing backup file:', err);
        setParseError(err.message || 'Tệp sao lưu bị lỗi định dạng hoặc không thể đọc được.');
      }
    };
    reader.readAsText(file);
  };

  // Request inline confirmation before restoring
  const handleRequestRestore = (sourceData?: BackupPayload) => {
    const target = sourceData || parsedBackup;
    if (!target) return;
    setActionError(null);
    setParseError(null);
    setPendingRestoreTarget(target);
  };

  // Execute confirmed Restore
  const handleConfirmRestore = async () => {
    const target = pendingRestoreTarget;
    if (!target) return;

    setIsRestoring(true);
    setParseError(null);
    setActionError(null);

    try {
      await onRestoreComplete({
        accounts: target.data.accounts || [],
        transactions: target.data.transactions || [],
        products: target.data.products || [],
        combos: target.data.combos || [],
        orders: target.data.orders || [],
        shopFinances: target.data.shopFinances || []
      }, restoreMode);

      setRestoreSuccess(`Đã phục hồi thành công ${target.data.transactions?.length || 0} giao dịch và ${target.data.accounts?.length || 0} tài khoản ví!`);
      setPendingRestoreTarget(null);
      setParsedBackup(null);
      setImportedFile(null);
    } catch (err: any) {
      console.error('Restore failed:', err);
      setParseError(err.message || 'Lỗi trong quá trình phục hồi dữ liệu. Vui lòng thử lại.');
      setPendingRestoreTarget(null);
    } finally {
      setIsRestoring(false);
    }
  };

  // Restore from Local Storage snapshot
  const handleRestoreFromLocalSnapshot = () => {
    setActionError(null);
    try {
      const stored = localStorage.getItem('meo_finance_latest_backup');
      if (!stored) {
        setActionError('Chưa có bản sao lưu cục bộ nào trong máy này.');
        return;
      }
      const parsed = JSON.parse(stored);
      setParsedBackup(parsed);
      setPendingRestoreTarget(null);
      setActiveTab('restore');
    } catch {
      setActionError('Bản sao lưu cục bộ bị hỏng hoặc không hợp lệ.');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 pt-safe pb-safe backdrop-blur-md animate-fade-in">
      <div className="w-full max-w-md bg-white rounded-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh] border border-black/[0.08]">
        {/* Apple Header */}
        <div className="bg-white border-b border-black/[0.06] px-6 py-4 text-[#1d1d1f] flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#34c759]/10 text-[#34c759] flex items-center justify-center shrink-0">
              <span className="material-symbols-rounded text-xl">cloud_sync</span>
            </div>
            <div>
              <p className="text-[11px] text-[#6e6e73] uppercase tracking-wider font-semibold">An toàn dữ liệu tuyệt đối</p>
              <h2 className="font-semibold text-base text-[#1d1d1f]">Sao lưu & Phục hồi (JSON)</h2>
            </div>
          </div>
          <button 
            onClick={onClose} 
            className="w-9 h-9 flex items-center justify-center bg-[#f5f5f7] hover:bg-black/5 active:scale-95 rounded-full transition-colors text-[#6e6e73]"
          >
            <span className="material-symbols-rounded text-base">close</span>
          </button>
        </div>

        {/* Tab Switcher: Sao lưu | Phục hồi */}
        <div className="px-6 pt-3 pb-2 bg-white border-b border-black/[0.04] shrink-0">
          <div className="flex bg-[#f5f5f7] p-1 rounded-2xl">
            <button
              type="button"
              onClick={() => { setActiveTab('backup'); setActionError(null); }}
              className={`flex-1 py-2.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-1.5 ${
                activeTab === 'backup'
                  ? 'bg-white text-[#1d1d1f] shadow-sm'
                  : 'text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              <span className="material-symbols-rounded text-base">download</span>
              <span>1. Sao lưu về máy</span>
            </button>

            <button
              type="button"
              onClick={() => { setActiveTab('restore'); setActionError(null); }}
              className={`flex-1 py-2.5 text-xs font-semibold rounded-xl transition-all flex items-center justify-center gap-1.5 ${
                activeTab === 'restore'
                  ? 'bg-white text-[#1d1d1f] shadow-sm'
                  : 'text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              <span className="material-symbols-rounded text-base">upload</span>
              <span>2. Phục hồi dữ liệu</span>
            </button>
          </div>
        </div>

        {/* Body Content */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5 bg-[#fafafa]">
          {actionError && (
            <div className="bg-[#fff2f0] border border-[#ffccc7] p-3.5 rounded-2xl flex items-start justify-between gap-2 text-left">
              <div className="flex items-start gap-2 text-xs text-[#cf1322]">
                <span className="material-symbols-rounded text-base shrink-0 mt-0.5">error</span>
                <span>{actionError}</span>
              </div>
              <button type="button" onClick={() => setActionError(null)} className="text-[#cf1322] hover:opacity-75">
                <span className="material-symbols-rounded text-sm">close</span>
              </button>
            </div>
          )}

          {/* Live Data Summary Card */}
          <div className="bg-white p-4 rounded-2xl border border-black/[0.06] shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6e6e73]">Dữ liệu hiện có</span>
              <span className="text-[11px] font-bold text-[#1d7a34] bg-[#34c759]/15 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                <span className="material-symbols-rounded text-[13px]">verified_user</span>
                Đang bảo vệ
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="bg-[#f5f5f7] p-2.5 rounded-xl">
                <p className="text-[11px] text-[#6e6e73] font-medium">Tài khoản ví</p>
                <p className="text-sm font-bold text-[#1d1d1f] tabular-nums">{accounts.length} ví</p>
                <p className="text-[11px] text-[#6e6e73] truncate tabular-nums">{formatCurrency(totalBalance)}</p>
              </div>

              <div className="bg-[#f5f5f7] p-2.5 rounded-xl">
                <p className="text-[11px] text-[#6e6e73] font-medium">Sổ giao dịch</p>
                <p className="text-sm font-bold text-[#1d1d1f] tabular-nums">{transactions.length}</p>
                <p className="text-[11px] text-[#6e6e73]">khoản thu chi</p>
              </div>

              <div className="bg-[#f5f5f7] p-2.5 rounded-xl">
                <p className="text-[11px] text-[#6e6e73] font-medium">Shop & Đơn</p>
                <p className="text-sm font-bold text-[#1d1d1f] tabular-nums">{orders.length}</p>
                <p className="text-[11px] text-[#6e6e73]">{products.length} sản phẩm</p>
              </div>
            </div>
          </div>

          {/* TAB 1: BACKUP */}
          {activeTab === 'backup' && (
            <div className="space-y-4">
              <div className="bg-white p-4 rounded-2xl border border-black/[0.06] shadow-sm space-y-3">
                <div className="flex items-center gap-2 text-[#1d1d1f] font-semibold text-xs">
                  <span className="material-symbols-rounded text-base text-[#0071e3]">shield</span>
                  <span>Tải bản sao lưu toàn bộ (JSON)</span>
                </div>
                <p className="text-[11px] text-[#555] leading-relaxed">
                  Tải một tệp tin <strong>.json</strong> chứa toàn bộ số dư ví, danh sách thu chi, đối soát nợ Mèo và đơn hàng shop. Bạn có thể lưu vào <strong>Tệp (Files / iCloud Drive)</strong> trên iPhone hoặc gửi qua Zalo để cất giữ trọn đời.
                </p>

                {/* Primary Backup Action */}
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  disabled={isExporting}
                  className="w-full py-3.5 px-4 bg-[#1d1d1f] hover:bg-black active:scale-[0.98] text-white rounded-2xl font-semibold text-xs shadow-sm flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  <span className="material-symbols-rounded text-base text-[#34c759]">
                    {exportSuccess ? 'check_circle' : 'ios_share'}
                  </span>
                  <span>
                    {isExporting ? 'Đang đóng gói dữ liệu...' : exportSuccess ? 'Đã tải / chia sẻ tệp sao lưu thành công ✓' : 'Tải file sao lưu toàn bộ (1 chạm)'}
                  </span>
                </button>

                {/* Copy JSON Text Secondary Option */}
                <button
                  type="button"
                  onClick={handleCopyJSON}
                  className="w-full py-2.5 bg-[#f5f5f7] hover:bg-[#e8e8ed] active:scale-[0.98] text-[#1d1d1f] font-semibold rounded-xl text-xs flex items-center justify-center gap-1.5 transition-all"
                >
                  <span className="material-symbols-rounded text-sm">content_copy</span>
                  <span>{copiedJSON ? 'Đã sao chép văn bản JSON ✓' : 'Sao chép nội dung JSON vào bộ nhớ tạm'}</span>
                </button>
              </div>

              {/* Local Snapshot Card */}
              {lastLocalBackupTime && (
                <div className="bg-[#f0f9ff] p-3.5 rounded-2xl border border-[#b9e6fe] flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2 text-[#026aa2] min-w-0">
                    <span className="material-symbols-rounded text-lg shrink-0">history</span>
                    <div className="min-w-0">
                      <p className="font-semibold text-[11px] truncate">Bản lưu cục bộ gần nhất:</p>
                      <p className="text-[11px] text-[#026aa2]/85">{new Date(lastLocalBackupTime).toLocaleString('vi-VN')}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRestoreFromLocalSnapshot}
                    className="px-3 py-2 bg-white text-[#026aa2] font-semibold text-[11px] rounded-lg border border-[#b9e6fe] shadow-xs hover:bg-[#f0f9ff] shrink-0"
                  >
                    Xem lại
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: RESTORE */}
          {activeTab === 'restore' && (
            <div className="space-y-4">
              {/* Success Notification */}
              {restoreSuccess && (
                <div className="bg-[#f6ffed] border border-[#b7eb8f] p-3.5 rounded-2xl text-left space-y-1 animate-fade-in">
                  <div className="flex items-center gap-1.5 text-[#389e0d] font-semibold text-xs">
                    <span className="material-symbols-rounded text-base">check_circle</span>
                    <span>Phục hồi thành công!</span>
                  </div>
                  <p className="text-[11px] text-[#237804] leading-relaxed">{restoreSuccess}</p>
                </div>
              )}

              {/* Error Notification */}
              {parseError && (
                <div className="bg-[#fff2f0] border border-[#ffccc7] p-3.5 rounded-2xl text-left space-y-1 animate-fade-in">
                  <div className="flex items-center gap-1.5 text-[#cf1322] font-semibold text-xs">
                    <span className="material-symbols-rounded text-base">error</span>
                    <span>Không thể đọc tệp sao lưu:</span>
                  </div>
                  <p className="text-[11px] text-[#a8071a] leading-relaxed">{parseError}</p>
                </div>
              )}

              {/* File Upload Drop Area */}
              <div
                onClick={() => fileInputRef.current?.click()}
                className="bg-white border-2 border-dashed border-black/[0.12] hover:border-[#0071e3] p-5 rounded-2xl text-center cursor-pointer transition-all active:scale-[0.99] space-y-2 group"
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept=".json,application/json"
                  className="hidden"
                />
                <div className="w-12 h-12 rounded-full bg-[#f5f5f7] group-hover:bg-[#0071e3]/10 text-[#0071e3] flex items-center justify-center mx-auto transition-colors">
                  <span className="material-symbols-rounded text-2xl">file_upload</span>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#1d1d1f]">
                    {importedFile ? importedFile.name : 'Chạm để chọn tệp sao lưu (.json)'}
                  </p>
                  <p className="text-[11px] text-[#6e6e73] mt-0.5">
                    Hỗ trợ tệp tải từ iPhone (iCloud/Files) hoặc máy tính
                  </p>
                </div>
              </div>

              {/* Parsed Preview Card */}
              {parsedBackup && (
                <div className="bg-white p-4 rounded-2xl border border-black/[0.06] shadow-sm space-y-3 animate-fade-in">
                  <div className="flex items-center justify-between border-b border-black/[0.06] pb-2.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#1d1d1f]">
                      <span className="material-symbols-rounded text-base text-[#34c759]">task_alt</span>
                      <span>Thông tin tệp sao lưu hợp lệ</span>
                    </div>
                    <span className="text-[11px] text-[#6e6e73]">
                      {parsedBackup.exportedAt ? new Date(parsedBackup.exportedAt).toLocaleDateString('vi-VN') : 'Bản sao lưu'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs text-[#424245]">
                    <div className="bg-[#f5f5f7] p-2.5 rounded-xl">
                      <span className="text-[#6e6e73] block text-[11px]">Giao dịch</span>
                      <strong className="text-[#1d1d1f] text-xs tabular-nums">{parsedBackup.data.transactions?.length || 0} mục</strong>
                    </div>
                    <div className="bg-[#f5f5f7] p-2.5 rounded-xl">
                      <span className="text-[#6e6e73] block text-[11px]">Tài khoản ví</span>
                      <strong className="text-[#1d1d1f] text-xs tabular-nums">{parsedBackup.data.accounts?.length || 0} ví</strong>
                    </div>
                    <div className="bg-[#f5f5f7] p-2.5 rounded-xl">
                      <span className="text-[#6e6e73] block text-[11px]">Sản phẩm shop</span>
                      <strong className="text-[#1d1d1f] text-xs tabular-nums">{parsedBackup.data.products?.length || 0} món</strong>
                    </div>
                    <div className="bg-[#f5f5f7] p-2.5 rounded-xl">
                      <span className="text-[#6e6e73] block text-[11px]">Đơn hàng shop</span>
                      <strong className="text-[#1d1d1f] text-xs tabular-nums">{parsedBackup.data.orders?.length || 0} đơn</strong>
                    </div>
                  </div>

                  {/* Mode Selector */}
                  <div className="space-y-1.5 pt-1">
                    <label className="text-[11px] font-semibold uppercase tracking-wider text-[#6e6e73] block">
                      Chế độ phục hồi
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => { setRestoreMode('replace'); setPendingRestoreTarget(null); }}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          restoreMode === 'replace'
                            ? 'bg-[#1d1d1f] text-white border-[#1d1d1f] shadow-xs'
                            : 'bg-[#f5f5f7] text-[#1d1d1f] border-black/[0.06]'
                        }`}
                      >
                        <p className="text-xs font-bold">Ghi đè sạch</p>
                        <p className={`text-[11px] ${restoreMode === 'replace' ? 'text-white/80' : 'text-[#6e6e73]'}`}>
                          Khuyên dùng chuẩn 100%
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => { setRestoreMode('merge'); setPendingRestoreTarget(null); }}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          restoreMode === 'merge'
                            ? 'bg-[#1d1d1f] text-white border-[#1d1d1f] shadow-xs'
                            : 'bg-[#f5f5f7] text-[#1d1d1f] border-black/[0.06]'
                        }`}
                      >
                        <p className="text-xs font-bold">Hợp nhất</p>
                        <p className={`text-[11px] ${restoreMode === 'merge' ? 'text-white/80' : 'text-[#6e6e73]'}`}>
                          Bổ sung chưa có
                        </p>
                      </button>
                    </div>
                  </div>

                  {/* Confirm Restore Panel or Trigger Button */}
                  {pendingRestoreTarget ? (
                    <div className="bg-[#fff2f0] border border-[#ffccc7] p-3.5 rounded-2xl space-y-3">
                      <p className="text-xs font-medium text-[#a8071a] leading-relaxed">
                        {restoreMode === 'replace'
                          ? `Chế độ "Ghi đè sạch" sẽ thay thế toàn bộ dữ liệu hiện tại bằng tệp sao lưu (${pendingRestoreTarget.data.transactions?.length || 0} giao dịch, ${pendingRestoreTarget.data.accounts?.length || 0} ví).`
                          : `Hợp nhất thêm ${pendingRestoreTarget.data.transactions?.length || 0} giao dịch từ tệp sao lưu vào hệ thống?`}
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setPendingRestoreTarget(null)}
                          disabled={isRestoring}
                          className="py-2.5 bg-white text-[#1d1d1f] font-semibold rounded-xl text-xs border border-black/[0.08]"
                        >
                          Huỷ
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmRestore}
                          disabled={isRestoring}
                          className="py-2.5 bg-[#e3001b] text-white font-semibold rounded-xl text-xs disabled:opacity-50"
                        >
                          {isRestoring ? 'Đang khôi phục...' : 'Xác nhận phục hồi'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRequestRestore()}
                      disabled={isRestoring}
                      className="w-full py-3.5 bg-[#e3001b] hover:bg-[#b30015] active:scale-[0.98] text-white font-bold rounded-2xl text-xs flex items-center justify-center gap-2 shadow-sm transition-all disabled:opacity-50"
                    >
                      <span className="material-symbols-rounded text-base">restore</span>
                      <span>Tiến hành phục hồi ngay</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Security & Reassurance Notice */}
          <div className="bg-white p-3.5 rounded-2xl border border-black/[0.06] text-left text-xs space-y-1 shadow-2xs">
            <div className="flex items-center gap-1.5 font-semibold text-[#1d1d1f]">
              <span className="material-symbols-rounded text-base text-[#34c759]">verified_user</span>
              <span>An toàn & Bảo mật 100%</span>
            </div>
            <p className="text-[11px] text-[#6e6e73] leading-relaxed">
              Tệp sao lưu chỉ chứa dữ liệu thu chi nội bộ của bạn, không chứa mật khẩu tài khoản ngân hàng. Bạn có thể sao lưu định kỳ mỗi tuần để an tâm dữ liệu luôn được lưu giữ an toàn.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-white border-t border-black/[0.06] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 bg-[#f5f5f7] hover:bg-[#e8e8ed] active:scale-[0.98] text-[#1d1d1f] font-medium rounded-2xl text-xs transition-all"
          >
            Đóng lại
          </button>
        </div>
      </div>
    </div>
  );
};
