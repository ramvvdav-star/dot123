import React, { useState } from 'react';
import {
  Banknote,
  BarChart3,
  BookOpenCheck,
  CalendarDays,
  CheckSquare,
  History,
  Layers,
  LayoutDashboard,
  ReceiptIndianRupee,
  RotateCcw,
  Scale,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  AccountingWorkspace,
  type AccountingSubTab,
} from '../../components/accounting/AccountingWorkspace';
import { AnalyticsDashboardModule } from '../../components/erp/AnalyticsDashboardModule';
import { ExpenseManagementModule } from '../../components/erp/ExpenseManagementModule';
import { PayrollManagementModule } from '../../components/erp/PayrollManagementModule';
import { SchoolCalendarModule } from '../../components/erp/SchoolCalendarModule';
import { SeoHead } from '../../components/SeoHead';
import { useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import { PortalLayout, type PortalNavGroup } from '../../layouts/PortalLayout';

type AccountantPortalTab =
  | AccountingSubTab
  | 'expenses'
  | 'payroll'
  | 'analytics'
  | 'calendar';

const ACCOUNTING_SUB_TABS: readonly AccountingSubTab[] = [
  'dashboard',
  'collect',
  'verification',
  'components',
  'offline',
  'adjustments',
  'reconciliation',
  'refunds',
  'cashbook',
  'reports',
  'audit',
];

export const AccountantPortalPage: React.FC = () => {
  const { user } = useAuth();
  const { data } = useSchoolData();
  const [activeTab, setActiveTab] = useState<AccountantPortalTab>('dashboard');
  const [toast, setToast] = useState<string | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const pendingVerificationCount = data.paymentSubmissions.filter(
    (s) => s.status === 'Pending Verification'
  ).length;
  const pendingChequeCount = data.offlinePayments.filter(
    (o) => o.payment_method === 'Cheque' && o.cheque_status === 'Pending Clearance'
  ).length;
  const pendingAdjustmentCount = data.financialAdjustments.filter(
    (a) => a.status === 'Pending Approval'
  ).length;

  const navGroups: PortalNavGroup[] = [
    {
      id: 'counter',
      label: 'Fee Counter',
      defaultOpen: true,
      items: [
        { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
        { id: 'collect', label: 'Collect Fees', icon: Wallet },
        {
          id: 'verification',
          label: 'UPI Verification Queue',
          icon: CheckSquare,
          badge: pendingVerificationCount,
        },
        {
          id: 'offline',
          label: 'Offline & Cheques',
          icon: Banknote,
          badge: pendingChequeCount,
        },
      ],
    },
    {
      id: 'ledger',
      label: 'Billing & Ledger',
      defaultOpen: false,
      items: [
        { id: 'components', label: 'Fee Structures & Dues', icon: Layers },
        {
          id: 'adjustments',
          label: 'Adjustments',
          icon: ShieldCheck,
          badge: pendingAdjustmentCount > 0 ? pendingAdjustmentCount : undefined,
        },
        { id: 'reconciliation', label: 'Bank Reconciliation', icon: Scale },
        { id: 'refunds', label: 'Refunds & Carry-Forward', icon: RotateCcw },
        { id: 'cashbook', label: 'Cashbook & Day-End', icon: BookOpenCheck },
      ],
    },
    {
      id: 'outflow',
      label: 'Expenses & Payroll',
      defaultOpen: false,
      items: [
        { id: 'expenses', label: 'Expenses & Budgets', icon: ReceiptIndianRupee },
        { id: 'payroll', label: 'Staff Payroll', icon: Wallet },
      ],
    },
    {
      id: 'reports',
      label: 'Reports & Audit',
      defaultOpen: false,
      items: [
        { id: 'analytics', label: 'Financial Analytics', icon: TrendingUp },
        { id: 'reports', label: 'Fee Reports & Exports', icon: BarChart3 },
        { id: 'audit', label: 'Audit Logs', icon: History },
        { id: 'calendar', label: 'Fee & Exam Calendar', icon: CalendarDays },
      ],
    },
  ];

  const isAccountingSubTab = (tab: AccountantPortalTab): tab is AccountingSubTab =>
    (ACCOUNTING_SUB_TABS as readonly string[]).includes(tab);

  return (
    <PortalLayout
      portalTitle="Accountant"
      portalSubtitle={`${user?.fullName || 'School Accountant'} · Fee Counter & Ledger`}
      navGroups={navGroups}
      activeTab={activeTab}
      onSelectTab={(id) => setActiveTab(id as AccountantPortalTab)}
      quickActions={
        <>
          <button
            type="button"
            onClick={() => setActiveTab('collect')}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F294A] text-white hover:bg-[#1B4170] cursor-pointer whitespace-nowrap"
          >
            Collect Fees
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('verification')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[#0F294A]/18 bg-white text-[#0F294A] hover:bg-[#F7F6F1] cursor-pointer whitespace-nowrap"
          >
            Verify UPI ({pendingVerificationCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cashbook')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[#0F294A]/18 bg-white text-[#0F294A] hover:bg-[#F7F6F1] cursor-pointer whitespace-nowrap"
          >
            Day-End Close
          </button>
        </>
      }
    >
      <SeoHead
        title={`Accountant Portal | ${data.settings.school_name}`}
        description="School fee management, UPI screenshot verification, component structures, expenses, payroll, P&L analytics, receipts, and financial reports."
      />

      {toast && (
        <div
          role="status"
          className="mb-5 px-4 py-3 rounded-xl bg-[#0F294A] text-white text-xs font-medium shadow-md no-print"
        >
          {toast}
        </div>
      )}

      {isAccountingSubTab(activeTab) && (
        <AccountingWorkspace
          activeSubTab={activeTab}
          onSubTabChange={(sub) => setActiveTab(sub)}
          notify={notify}
        />
      )}

      {activeTab === 'expenses' && <ExpenseManagementModule />}
      {activeTab === 'payroll' && <PayrollManagementModule />}
      {activeTab === 'analytics' && (
        <AnalyticsDashboardModule
          includeFinancePnl={true}
          title="Financial, Collection & P&L Analytics"
        />
      )}
      {activeTab === 'calendar' && <SchoolCalendarModule role="accountant" canEdit={false} />}
    </PortalLayout>
  );
};
