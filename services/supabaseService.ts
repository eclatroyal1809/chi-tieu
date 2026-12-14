
import { supabase } from '../supabaseClient';
import { Account, Transaction } from '../types';

// --- MAPPING HELPERS ---
// Chuyển đổi dữ liệu từ DB (snake_case) sang Frontend (camelCase)
const mapAccountFromDB = (data: any): Account => ({
    id: data.id,
    name: data.name,
    balance: Number(data.balance),
    color: data.color,
    icon: data.icon
});

const mapTransactionFromDB = (data: any): Transaction => ({
    id: data.id,
    date: data.date,
    description: data.description,
    amount: Number(data.amount),
    accountId: data.account_id,
    toAccountId: data.to_account_id,
    splitType: data.split_type,
    type: data.type,
    isSettled: data.is_settled,
    settlementId: data.settlement_id
});

// --- ACCOUNTS ---
export const getAccounts = async (): Promise<Account[]> => {
    const { data, error } = await supabase.from('accounts').select('*').order('id');
    if (error) throw error;
    return data.map(mapAccountFromDB);
};

export const upsertAccount = async (account: Account) => {
    const { error } = await supabase.from('accounts').upsert({
        id: account.id,
        name: account.name,
        balance: account.balance,
        color: account.color,
        icon: account.icon
    });
    if (error) throw error;
};

export const updateAccountBalance = async (accountId: string, newBalance: number) => {
    const { error } = await supabase.from('accounts')
        .update({ balance: newBalance })
        .eq('id', accountId);
    if (error) throw error;
};

// Hàm tiện ích để seed dữ liệu ban đầu nếu bảng rỗng
export const seedAccountsIfEmpty = async (initialAccounts: Account[]) => {
    const { count, error } = await supabase.from('accounts').select('*', { count: 'exact', head: true });
    if (error) throw error;
    if (count === 0) {
        const dbData = initialAccounts.map(acc => ({
            id: acc.id,
            name: acc.name,
            balance: acc.balance,
            color: acc.color,
            icon: acc.icon
        }));
        const { error: insertError } = await supabase.from('accounts').insert(dbData);
        if (insertError) throw insertError;
        return true; // Seeded
    }
    return false; // Already exists
};

export const ensureTetSavingExists = async (initialAccounts: Account[]) => {
    const { data } = await supabase.from('accounts').select('id').eq('id', 'TET_SAVING');
    if (!data || data.length === 0) {
        const tetSaving = initialAccounts.find(a => a.id === 'TET_SAVING');
        if (tetSaving) {
            // Initialize with 295,000 as requested by user
            const dbData = {
                id: tetSaving.id,
                name: tetSaving.name,
                balance: 295000,
                color: tetSaving.color,
                icon: tetSaving.icon
            };
            await supabase.from('accounts').insert([dbData]);
        }
    }
};

// --- TRANSACTIONS ---
export const getTransactions = async (): Promise<Transaction[]> => {
    const { data, error } = await supabase.from('transactions').select('*').order('date', { ascending: false });
    if (error) throw error;
    return data.map(mapTransactionFromDB);
};

export const addTransaction = async (tx: Transaction) => {
    const { error } = await supabase.from('transactions').insert({
        id: tx.id,
        date: tx.date,
        description: tx.description,
        amount: tx.amount,
        account_id: tx.accountId,
        to_account_id: tx.toAccountId,
        split_type: tx.splitType,
        type: tx.type,
        is_settled: tx.isSettled,
        settlement_id: tx.settlementId
    });
    if (error) throw error;
};

export const updateTransaction = async (tx: Transaction) => {
    const { error } = await supabase.from('transactions')
        .update({
            date: tx.date,
            description: tx.description,
            amount: tx.amount,
            account_id: tx.accountId,
            to_account_id: tx.toAccountId,
            split_type: tx.splitType,
            type: tx.type,
            is_settled: tx.isSettled,
            settlement_id: tx.settlementId
        })
        .eq('id', tx.id);
    if (error) throw error;
};

export const deleteTransaction = async (id: string) => {
    const { error } = await supabase.from('transactions').delete().eq('id', id);
    if (error) throw error;
};

export const deleteTransactions = async (ids: string[]) => {
    const { error } = await supabase.from('transactions').delete().in('id', ids);
    if (error) throw error;
};

// Hàm xử lý settlement (cập nhật nhiều giao dịch cùng lúc)
export const updateTransactionsAsSettled = async (txIds: string[], settlementId: string) => {
    const { error } = await supabase.from('transactions')
        .update({ is_settled: true, settlement_id: settlementId })
        .in('id', txIds);
    if (error) throw error;
};

// Hàm xử lý un-settle (khi xoá settlement)
export const updateTransactionsAsUnsettled = async (settlementId: string) => {
    const { error } = await supabase.from('transactions')
        .update({ is_settled: false, settlement_id: null })
        .eq('settlement_id', settlementId);
    if (error) throw error;
};

// --- SHOP PRODUCTS ---
export const getShopProducts = async (): Promise<any[]> => {
    const { data, error } = await supabase.from('shop_products').select('*').order('import_date', { ascending: false });
    if (error) throw error;
    return data.map(p => ({
        id: p.id,
        shopId: p.shop_id,
        name: p.name,
        originalPrice: Number(p.original_price),
        sellingPrice: Number(p.selling_price),
        stock: Number(p.stock),
        importDate: p.import_date
    }));
};

export const addShopProduct = async (product: any) => {
    const { error } = await supabase.from('shop_products').insert({
        id: product.id,
        shop_id: product.shopId,
        name: product.name,
        original_price: product.originalPrice,
        selling_price: product.sellingPrice,
        stock: product.stock,
        import_date: product.importDate
    });
    if (error) throw error;
};

export const updateShopProductStock = async (productId: string, newStock: number) => {
    const { error } = await supabase.from('shop_products')
        .update({ stock: newStock })
        .eq('id', productId);
    if (error) throw error;
};

export const updateShopProduct = async (productId: string, updates: any) => {
    const dbUpdates: any = {};
    if (updates.name !== undefined) dbUpdates.name = updates.name;
    if (updates.originalPrice !== undefined) dbUpdates.original_price = updates.originalPrice;
    if (updates.sellingPrice !== undefined) dbUpdates.selling_price = updates.sellingPrice;
    if (updates.stock !== undefined) dbUpdates.stock = updates.stock;
    if (updates.importDate !== undefined) dbUpdates.import_date = updates.importDate;
    const { error } = await supabase.from('shop_products')
        .update(dbUpdates)
        .eq('id', productId);
    if (error) throw error;
};

export const deleteShopProduct = async (productId: string) => {
    const { error } = await supabase.from('shop_products')
        .delete()
        .eq('id', productId);
    if (error) throw error;
};

// --- SHOP ORDERS ---
export const getShopOrders = async (): Promise<any[]> => {
    const { data, error } = await supabase.from('shop_orders').select('*').order('date', { ascending: false });
    if (error) throw error;
    return data.map(o => ({
        id: o.id,
        shopId: o.shop_id,
        channel: o.channel,
        name: o.name,
        phone: o.phone,
        address: o.address,
        productId: o.product_id,
        qty: Number(o.qty),
        deposit: Number(o.deposit),
        shipping: Number(o.shipping),
        voucher: Number(o.voucher),
        paymentFee: Number(o.payment_fee),
        status: o.status,
        paymentMethod: o.payment_method,
        totalAmount: Number(o.total_amount),
        netRevenue: Number(o.net_revenue),
        date: o.date
    }));
};

export const addShopOrder = async (order: any) => {
    const { error } = await supabase.from('shop_orders').insert({
        id: order.id,
        shop_id: order.shopId,
        channel: order.channel,
        name: order.name,
        phone: order.phone,
        address: order.address,
        product_id: order.productId,
        qty: Number(order.qty) || 0,
        deposit: Number(order.deposit) || 0,
        shipping: Number(order.shipping) || 0,
        voucher: Number(order.voucher) || 0,
        payment_fee: Number(order.paymentFee) || 0,
        status: order.status,
        payment_method: order.paymentMethod,
        total_amount: order.totalAmount,
        net_revenue: order.netRevenue,
        date: order.date
    });
    if (error) throw error;
};

export const updateShopOrder = async (orderId: string, updates: any) => {
    const dbUpdates: any = {};
    if (updates.status !== undefined) dbUpdates.status = updates.status;
    if (updates.paymentMethod !== undefined) dbUpdates.payment_method = updates.paymentMethod;
    
    const { error } = await supabase.from('shop_orders')
        .update(dbUpdates)
        .eq('id', orderId);
    if (error) throw error;
};

export const deleteShopOrder = async (orderId: string) => {
    const { error } = await supabase.from('shop_orders').delete().eq('id', orderId);
    if (error) throw error;
};

// --- SHOP FINANCES ---
const getShopFinanceAccountMap = (): Record<string, string> => {
    try {
        const raw = localStorage.getItem('meo_shop_finance_accounts');
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
};

const saveShopFinanceAccountMap = (id: string, accountId?: string) => {
    if (!accountId) return;
    try {
        const map = getShopFinanceAccountMap();
        map[id] = accountId;
        localStorage.setItem('meo_shop_finance_accounts', JSON.stringify(map));
    } catch {
        // ignore storage quota
    }
};

export const getShopFinances = async (): Promise<any[]> => {
    const { data, error } = await supabase.from('shop_finances').select('*').order('date', { ascending: false });
    if (error) throw error;
    const localMap = getShopFinanceAccountMap();
    return data.map(f => ({
        id: f.id,
        shopId: f.shop_id,
        type: f.type,
        amount: Number(f.amount),
        description: f.description,
        category: f.category,
        date: f.date,
        accountId: f.account_id || localMap[f.id] || undefined
    }));
};

export const addShopFinance = async (finance: any) => {
    if (finance.accountId) {
        saveShopFinanceAccountMap(finance.id, finance.accountId);
    }
    const basePayload = {
        id: finance.id,
        shop_id: finance.shopId,
        type: finance.type,
        amount: finance.amount,
        description: finance.description,
        category: finance.category,
        date: finance.date
    };
    const { error } = await supabase.from('shop_finances').insert({
        ...basePayload,
        ...(finance.accountId ? { account_id: finance.accountId } : {})
    });
    if (error) {
        const msg = String(error.message || '').toLowerCase();
        if (error.code === 'PGRST204' || error.code === '42703' || msg.includes('account_id')) {
            const { error: fallbackError } = await supabase.from('shop_finances').insert(basePayload);
            if (fallbackError) throw fallbackError;
            return;
        }
        throw error;
    }
};

export const deleteShopFinance = async (id: string) => {
    const { error } = await supabase.from('shop_finances').delete().eq('id', id);
    if (error) throw error;
};

// --- SHOP STOCK MOVES ---
export const getShopStockMoves = async (shopId?: string): Promise<any[]> => {
    let query = supabase.from('shop_stock_moves').select('*').order('date', { ascending: false });
    if (shopId) query = query.eq('shop_id', shopId);
    const { data, error } = await query;
    if (error) throw error;
    return (data || []).map((m: any) => ({
        id: m.id,
        shopId: m.shop_id,
        productId: m.product_id,
        type: m.type, // 'IN' | 'OUT'
        qty: Number(m.qty),
        unitCost: Number(m.unit_cost),
        sellingPrice: Number(m.selling_price),
        reason: m.reason, // 'import' | 'refill' | 'order' | 'adjust'
        refId: m.ref_id,
        date: m.date
    }));
};

export const addShopStockMove = async (move: any) => {
    const { error } = await supabase.from('shop_stock_moves').insert({
        id: move.id,
        shop_id: move.shopId,
        product_id: move.productId,
        type: move.type,
        qty: move.qty,
        unit_cost: move.unitCost ?? 0,
        selling_price: move.sellingPrice ?? 0,
        reason: move.reason,
        ref_id: move.refId || null,
        date: move.date
    });
    if (error) throw error;
};

// --- SHOP COMBOS ---
export const getShopCombos = async (shopId: string): Promise<any[]> => {
    const { data, error } = await supabase
        .from('shop_combos')
        .select('*')
        .eq('shop_id', shopId)
        .order('created_at', { ascending: false });
    if (error) {
        // If table doesn't exist yet, return empty array instead of crashing
        if (error.code === '42P01') return [];
        throw error;
    }
    return (data || []).map(c => ({
        id: c.id,
        shopId: c.shop_id,
        name: c.name,
        price: Number(c.price),
        cost: Number(c.cost || 0),
        stock: Number(c.stock || 0),
        description: c.description,
        items: typeof c.items === 'string' ? JSON.parse(c.items) : c.items,
        createdAt: c.created_at
    }));
};

export const addShopCombo = async (combo: any) => {
    const { error } = await supabase.from('shop_combos').insert({
        id: combo.id,
        shop_id: combo.shopId,
        name: combo.name,
        price: combo.price,
        cost: combo.cost || 0,
        stock: combo.stock || 0,
        description: combo.description,
        items: Array.isArray(combo.items) ? JSON.stringify(combo.items) : combo.items,
        created_at: new Date().toISOString()
    });
    if (error) throw error;
};

export const updateShopComboStock = async (comboId: string, newStock: number) => {
    const { error } = await supabase.from('shop_combos').update({ stock: newStock }).eq('id', comboId);
    if (error) throw error;
};

export const deleteShopCombo = async (comboId: string) => {
    const { error } = await supabase.from('shop_combos').delete().eq('id', comboId);
    if (error) throw error;
};

export const getPiggyPlan = async (): Promise<any | null> => {
    const { data, error } = await supabase
        .from('piggy_plans')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1);
    if (error) throw error;
    const row = data && data[0];
    return row ? row.plan : null;
};

export const upsertPiggyPlan = async (plan: any) => {
    const { error } = await supabase.from('piggy_plans').upsert({
        id: plan.id,
        plan,
        updated_at: new Date().toISOString()
    });
    if (error) throw error;
};

export const deletePiggyPlan = async (id: string) => {
    const { error } = await supabase.from('piggy_plans').delete().eq('id', id);
    if (error) throw error;
};

export const getGoldState = async (): Promise<any | null> => {
    const { data, error } = await supabase
        .from('gold_states')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1);
    if (error) throw error;
    const row = data && data[0];
    return row ? row.state : null;
};

export const upsertGoldState = async (state: any) => {
    const { error } = await supabase.from('gold_states').upsert({
        id: state.id,
        state,
        updated_at: new Date().toISOString()
    });
    if (error) throw error;
};

// --- BACKUP RESTORE ---
export const restoreBackupToDatabase = async (data: {
    accounts?: Account[];
    transactions?: Transaction[];
    products?: any[];
    combos?: any[];
    orders?: any[];
    shopFinances?: any[];
}, mode: 'replace' | 'merge' = 'replace') => {
    // 1. Accounts
    if (data.accounts && data.accounts.length > 0) {
        const dbAccounts = data.accounts.map(acc => ({
            id: acc.id,
            name: acc.name,
            balance: Number(acc.balance) || 0,
            color: acc.color,
            icon: acc.icon
        }));
        await supabase.from('accounts').upsert(dbAccounts);
    }

    // 2. Transactions
    if (data.transactions && data.transactions.length > 0) {
        if (mode === 'replace') {
            try {
                await supabase.from('transactions').delete().neq('id', '___non_existent___');
            } catch (delErr) {
                console.warn('Could not truncate transactions, relying on upsert:', delErr);
            }
        }
        const dbTxList = data.transactions.map(tx => ({
            id: String(tx.id),
            date: tx.date,
            description: tx.description,
            amount: Number(tx.amount) || 0,
            account_id: tx.accountId,
            to_account_id: tx.toAccountId || null,
            split_type: tx.splitType,
            type: tx.type,
            is_settled: tx.isSettled ?? false,
            settlement_id: tx.settlementId || null
        }));

        for (let i = 0; i < dbTxList.length; i += 50) {
            const chunk = dbTxList.slice(i, i + 50);
            const { error } = await supabase.from('transactions').upsert(chunk);
            if (error) console.error("Error upserting transactions chunk:", error);
        }
    }

    // 3. Shop Products
    if (data.products && data.products.length > 0) {
        const dbProducts = data.products.map(p => ({
            id: String(p.id),
            shop_id: p.shopId || p.shop_id || '1',
            name: p.name,
            original_price: Number(p.originalPrice ?? p.original_price ?? 0),
            selling_price: Number(p.sellingPrice ?? p.selling_price ?? 0),
            stock: Number(p.stock ?? 0),
            import_date: p.importDate || p.import_date || new Date().toISOString()
        }));
        for (let i = 0; i < dbProducts.length; i += 50) {
            const chunk = dbProducts.slice(i, i + 50);
            await supabase.from('shop_products').upsert(chunk);
        }
    }

    // 4. Shop Combos
    if (data.combos && data.combos.length > 0) {
        const dbCombos = data.combos.map(c => ({
            id: String(c.id),
            shop_id: c.shopId || c.shop_id || '1',
            name: c.name,
            price: Number(c.price ?? 0),
            cost: Number(c.cost ?? 0),
            stock: Number(c.stock ?? 0),
            description: c.description || '',
            items: typeof c.items === 'string' ? c.items : JSON.stringify(c.items || []),
            created_at: c.createdAt || c.created_at || new Date().toISOString()
        }));
        for (let i = 0; i < dbCombos.length; i += 50) {
            const chunk = dbCombos.slice(i, i + 50);
            try {
                await supabase.from('shop_combos').upsert(chunk);
            } catch (err) {
                console.warn('Combo upsert error:', err);
            }
        }
    }

    // 5. Shop Orders
    if (data.orders && data.orders.length > 0) {
        const dbOrders = data.orders.map(o => ({
            id: String(o.id),
            shop_id: o.shopId || o.shop_id || '1',
            channel: o.channel || 'DIRECT',
            name: o.name || '',
            phone: o.phone || '',
            address: o.address || '',
            product_id: o.productId || o.product_id || '',
            qty: Number(o.qty ?? 1),
            deposit: Number(o.deposit ?? 0),
            shipping: Number(o.shipping ?? 0),
            voucher: Number(o.voucher ?? 0),
            payment_fee: Number(o.paymentFee ?? o.payment_fee ?? 0),
            status: o.status || 'DONE',
            payment_method: o.paymentMethod || o.payment_method || 'CASH',
            total_amount: Number(o.totalAmount ?? o.total_amount ?? 0),
            net_revenue: Number(o.netRevenue ?? o.net_revenue ?? 0),
            date: o.date || new Date().toISOString()
        }));
        for (let i = 0; i < dbOrders.length; i += 50) {
            const chunk = dbOrders.slice(i, i + 50);
            await supabase.from('shop_orders').upsert(chunk);
        }
    }

    // 6. Shop Finances
    if (data.shopFinances && data.shopFinances.length > 0) {
        data.shopFinances.forEach(f => {
            const accId = f.accountId || f.account_id;
            if (f.id && accId) {
                saveShopFinanceAccountMap(String(f.id), accId);
            }
        });
        const dbFinances = data.shopFinances.map(f => ({
            id: String(f.id),
            shop_id: f.shopId || f.shop_id || '1',
            type: f.type || 'EXPENSE',
            amount: Number(f.amount ?? 0),
            description: f.description || '',
            category: f.category || '',
            date: f.date || new Date().toISOString()
        }));
        for (let i = 0; i < dbFinances.length; i += 50) {
            const chunk = dbFinances.slice(i, i + 50);
            await supabase.from('shop_finances').upsert(chunk);
        }
    }
};
