import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Briefcase,
  Calculator,
  GraduationCap,
  KeyRound,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
} from 'lucide-react';
import { SchoolCrest } from '../../components/SchoolCrest';
import { SeoHead } from '../../components/SeoHead';
import { getPortalPathForRole, SAMPLE_PERSONAS, useAuth } from '../../context/AuthContext';
import { useSchoolData } from '../../context/SchoolDataContext';
import type { UserRole } from '../../types/school';

interface DemoRoleSpec {
  role: UserRole;
  title: string;
  loginId: string;
  group: 'Leadership & Governance' | 'Operations & Finance' | 'Classroom & Family';
  scopeSummary: string;
  icon: React.ComponentType<{ className?: string }>;
}

const DEMO_ROLES: DemoRoleSpec[] = [
  {
    role: 'super_admin',
    title: 'Super Admin',
    loginId: 'super_admin',
    group: 'Leadership & Governance',
    scopeSummary: 'Institutional command centre, RBAC permissions matrix, P&L finance, payroll, security logs, and backups.',
    icon: ShieldAlert,
  },
  {
    role: 'admin',
    title: 'School Administrator',
    loginId: 'admin',
    group: 'Leadership & Governance',
    scopeSummary: 'Grouped ERP workspaces for admissions, people, academics, RFID operations, transport, and CMS.',
    icon: ShieldCheck,
  },
  {
    role: 'principal',
    title: 'Principal',
    loginId: 'principal',
    group: 'Leadership & Governance',
    scopeSummary: 'Executive action dashboard, attendance exceptions, approval inbox, workload matrix, and interventions.',
    icon: Briefcase,
  },
  {
    role: 'accountant',
    title: 'Accountant',
    loginId: 'accountant',
    group: 'Operations & Finance',
    scopeSummary: 'Collect fees counter, manual UPI verification queue, reconciliation, expenses, payroll, and day-end closing.',
    icon: Calculator,
  },
  {
    role: 'librarian',
    title: 'Librarian',
    loginId: 'librarian',
    group: 'Operations & Finance',
    scopeSummary: 'Book catalog, barcode labels, student and staff issue/return desk, overdue tracking, and fines.',
    icon: BookOpen,
  },
  {
    role: 'employee',
    title: 'Employee / Staff',
    loginId: 'employee',
    group: 'Operations & Finance',
    scopeSummary: 'Daily attendance, leave balance and applications, operational tasks, and service certificates.',
    icon: UserCog,
  },
  {
    role: 'teacher',
    title: 'Teacher',
    loginId: 'teacher',
    group: 'Classroom & Family',
    scopeSummary: "Today's timetable workspace, section-scoped attendance, homework, study materials, marks, and PTMs.",
    icon: GraduationCap,
  },
  {
    role: 'parent',
    title: 'Parent / Guardian',
    loginId: 'parent',
    group: 'Classroom & Family',
    scopeSummary: 'Mobile-first experience with child switching, arrival/departure logs, fees, UPI upload, and complaints.',
    icon: Users,
  },
  {
    role: 'student',
    title: 'Student',
    loginId: 'student',
    group: 'Classroom & Family',
    scopeSummary: "Today's timetable, homework submissions, exams, study materials, attendance, receipts, and library.",
    icon: BookOpen,
  },
];

const GROUPS: DemoRoleSpec['group'][] = [
  'Leadership & Governance',
  'Operations & Finance',
  'Classroom & Family',
];

export const DemoAccountsPage: React.FC = () => {
  const { data } = useSchoolData();
  const { isSupabaseMode, enterSamplePortal } = useAuth();
  const navigate = useNavigate();

  const handleLaunchDemo = (role: UserRole) => {
    if (isSupabaseMode) return;
    const session = enterSamplePortal(role);
    navigate(getPortalPathForRole(session.role));
  };

  return (
    <div className="min-h-screen bg-[#F7F6F1] text-[#1E242B]">
      <SeoHead
        title={`Demo Accounts | ${data.settings.school_name}`}
        description={`Explore all nine ERP role portals in local Demo Mode for ${data.settings.school_name}.`}
      />

      <header className="bg-[#091B33] text-white border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-[#D4AD60] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>School Website</span>
          </Link>

          <div className="flex items-center gap-4">
            <Link
              to="/config"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#F7F6F1]/85 hover:text-white whitespace-nowrap shrink-0"
            >
              <Settings className="w-4 h-4 text-[#D4AD60]" aria-hidden="true" />
              <span>Setup</span>
            </Link>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#D4AD60] text-[#091B33] hover:bg-[#e1bd74] transition-colors whitespace-nowrap shrink-0"
            >
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Standard sign in</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10">
        <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-[#0F294A]/12">
          <div className="space-y-3 max-w-3xl">
            <div className="flex items-center gap-3">
              <SchoolCrest className="w-10 h-10 shrink-0" />
              <span className="text-xs font-medium text-[#B68F43]">
                {isSupabaseMode
                  ? 'Production Mode Active · Demo Disabled'
                  : 'Demo Environment · Synthetic Data · Persists Locally'}
              </span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#0F294A] text-balance">
              Explore all nine role workspaces
            </h1>
            <p className="text-sm text-[#525B66] leading-relaxed">
              {isSupabaseMode
                ? 'Production Mode is connected to Supabase. Sample demo accounts are completely disabled and cannot be launched here. Sign in using your issued school credentials.'
                : 'Launch any portal below to evaluate end-to-end admissions, accounting, RFID logs, timetabling, HR, library, and parent workflows. All changes persist in your browser without requiring Supabase or API keys.'}
            </p>
          </div>

          <div className="text-xs text-[#525B66] space-y-1 shrink-0 font-mono">
            <p>Mode · {isSupabaseMode ? 'PRODUCTION' : 'DEMO'}</p>
            <p>RFID Events · Software Simulated</p>
            <p>Storage · {isSupabaseMode ? 'PostgreSQL + RLS' : 'Local IndexedDB'}</p>
          </div>
        </section>

        {GROUPS.map((groupName) => (
          <section key={groupName} className="space-y-4">
            <h2 className="font-serif text-xl font-semibold text-[#0F294A]">{groupName}</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {DEMO_ROLES.filter((r) => r.group === groupName).map((item) => {
                const persona = SAMPLE_PERSONAS[item.role];
                const Icon = item.icon;
                return (
                  <article
                    key={item.role}
                    className="bg-white border border-[#0F294A]/12 rounded-xl p-6 flex flex-col justify-between gap-5"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="w-10 h-10 rounded-lg bg-[#0F294A] text-[#D4AD60] flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <span className="font-mono text-xs text-[#525B66]">
                          ID: {item.loginId}
                        </span>
                      </div>

                      <div>
                        <h3 className="font-serif text-lg font-semibold text-[#0F294A]">
                          {item.title}
                        </h3>
                        <p className="text-xs text-[#525B66] mt-1 leading-relaxed">
                          {item.scopeSummary}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-[#0F294A]/10 text-xs space-y-0.5">
                        <p className="font-medium text-[#1E242B] truncate">{persona.fullName}</p>
                        <p className="text-[#525B66] font-mono text-[11px] truncate">
                          {persona.email}
                        </p>
                      </div>
                    </div>

                    <div>
                      {isSupabaseMode ? (
                        <Link
                          to="/login"
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold border border-[#0F294A]/20 text-[#0F294A] hover:bg-[#F7F6F1] transition-colors"
                        >
                          <span>Sign in via Supabase</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </Link>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleLaunchDemo(item.role)}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-[#0F294A] text-white hover:bg-[#1B4170] transition-colors cursor-pointer"
                        >
                          <span>Enter {item.title}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#D4AD60]" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
};
