import React, { useMemo } from 'react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { SplitType, Transaction, TransactionType } from '../types';

interface MonthlyStatsProps {
  transactions: Transaction[];
}

export const MonthlyStats: React.FC<MonthlyStatsProps> = ({ transactions }) => {
  const { totalIncome, totalExpense, chartData } = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const dataMap = new Map<number, { day: number; income: number; expense: number }>();

    for (let i = 1; i <= daysInMonth; i++) {
      dataMap.set(i, { day: i, income: 0, expense: 0 });
    }

    let income = 0;
    let expense = 0;

    transactions.forEach(t => {
      const date = new Date(t.date);
      if (Number.isNaN(date.getTime())) return;
      if (date.getMonth() === currentMonth && date.getFullYear() === currentYear) {
        if (t.type === TransactionType.TRANSFER || t.type === TransactionType.SETTLEMENT) return;

        const day = date.getDate();
        const entry = dataMap.get(day);

        if (entry) {
          if (t.type === TransactionType.INCOME) {
            entry.income += t.amount;
            income += t.amount;
          } else if (t.type === TransactionType.EXPENSE && t.splitType !== SplitType.MEO_PAID) {
            entry.expense += t.amount;
            expense += t.amount;
          }
        }
      }
    });

    const chartData = Array.from(dataMap.values()).sort((a, b) => a.day - b.day);

    return { totalIncome: income, totalExpense: expense, chartData };
  }, [transactions]);

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(amount);
  };

  const currentMonthLabel = new Date().toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' });

  return (
    <div className="bg-white rounded-[26px] p-5 sm:p-6 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
      <div className="flex justify-between items-baseline mb-4">
        <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-[#1d1d1f] capitalize">
          {currentMonthLabel}
        </h3>
        <span className="text-xs font-medium text-[#86868b]">Dòng tiền tháng</span>
      </div>

      {/* Unboxed Clean Summary Row */}
      <div className="grid grid-cols-2 gap-4 pb-4 mb-3 border-b border-black/[0.06]">
        <div>
          <p className="text-xs font-medium text-[#6e6e73] mb-0.5">Thu nhập</p>
          <p className="text-[17px] font-semibold text-[#1b7f37] tracking-[-0.02em] tabular-nums truncate">
            {formatCurrency(totalIncome)}
          </p>
        </div>

        <div className="border-l border-black/[0.06] pl-4">
          <p className="text-xs font-medium text-[#6e6e73] mb-0.5">Chi tiêu</p>
          <p className="text-[17px] font-semibold text-[#1d1d1f] tracking-[-0.02em] tabular-nums truncate">
            {formatCurrency(totalExpense)}
          </p>
        </div>
      </div>

      {/* Clean Area Sparkline */}
      <div className="h-32 w-full min-w-0 -ml-3">
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={128}>
          <AreaChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="appleIncomeGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#34c759" stopOpacity={0.22} />
                <stop offset="95%" stopColor="#34c759" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="appleExpenseGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#0071e3" stopOpacity={0.18} />
                <stop offset="95%" stopColor="#0071e3" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="day"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 10, fill: '#86868b' }}
              interval={4}
            />
            <YAxis hide domain={[0, 'auto']} />
            <Tooltip
              contentStyle={{
                backgroundColor: 'rgba(255, 255, 255, 0.96)',
                backdropFilter: 'blur(10px)',
                borderRadius: '14px',
                border: '1px solid rgba(0, 0, 0, 0.06)',
                color: '#1d1d1f',
                fontSize: '12px',
                padding: '8px 12px',
                boxShadow: '0 8px 24px rgba(0, 0, 0, 0.08)',
              }}
              itemStyle={{ color: '#1d1d1f', padding: '2px 0' }}
              formatter={(value: number) => [formatCurrency(value), '']}
              labelFormatter={(label) => `Ngày ${label}`}
            />
            <Area
              type="monotone"
              dataKey="income"
              stroke="#34c759"
              strokeWidth={1.5}
              fillOpacity={1}
              fill="url(#appleIncomeGrad)"
              name="Thu"
            />
            <Area
              type="monotone"
              dataKey="expense"
              stroke="#0071e3"
              strokeWidth={2}
              fillOpacity={1}
              fill="url(#appleExpenseGrad)"
              name="Chi"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
