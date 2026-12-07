import React, { useState, useMemo } from 'react';
import { useEMS } from '../../context/EMSContext';
import { AuditLogEntry, UserRole } from '../../types';
import {
  History,
  ShieldCheck,
  Search,
  Filter,
  Download,
  Calendar,
  User,
  ArrowRight,
  Layers,
} from 'lucide-react';
import { exportToCsv, getLocalISODate } from '../../utils/academicCalculations';

export const AuditTrailModule: React.FC = () => {
  const { auditLogs, currentInstitution, currentRole } = useEMS();

  const [searchQuery, setSearchQuery] = useState('');
  const [actionFilter, setActionFilter] = useState<string>('All');
  const [roleFilter, setRoleFilter] = useState<string>('All');

  const filteredLogs = useMemo(() => {
    return auditLogs.filter(log => {
      if (currentRole !== 'super_admin' && (!currentInstitution?.id || log.institutionId !== currentInstitution.id)) {
        return false;
      }
      const q = searchQuery.toLowerCase().trim();
      const matchSearch =
        !q ||
        log.module.toLowerCase().includes(q) ||
        log.targetRecord.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q);

      const matchAction = actionFilter === 'All' || log.actionType === actionFilter;
      const matchRole = roleFilter === 'All' || log.role === roleFilter;

      return matchSearch && matchAction && matchRole;
    });
  }, [auditLogs, currentRole, currentInstitution?.id, searchQuery, actionFilter, roleFilter]);

  const handleExportCsv = () => {
    const headers = ['Timestamp', 'Active Role', 'Action Type', 'Module', 'Target Record', 'Details'];
    const rows = filteredLogs.map(l => [
      l.timestamp,
      l.role,
      l.actionType,
      l.module,
      l.targetRecord,
      l.details,
    ]);
    exportToCsv(`Audit_Trail_${getLocalISODate()}`, headers, rows);
  };

  const getActionBadgeColor = (action: AuditLogEntry['actionType']) => {
    switch (action) {
      case 'CREATE':
        return 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60';
      case 'UPDATE':
        return 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800/60';
      case 'DELETE':
      case 'ARCHIVE':
        return 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/60';
      case 'PAYMENT':
        return 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800/60';
      case 'ATTENDANCE':
        return 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800/60';
      case 'MARKS':
        return 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800/60';
      default:
        return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              Real-Time Audit Trail (Immutable System Ledger)
            </h1>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
              Feature 8 Active
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Every state mutation (student admission, payment, attendance commit, marks entry) is logged with timestamp, role, and details.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="p-2 sm:px-3 sm:py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700/80 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors cursor-pointer min-h-[44px] flex items-center gap-1.5 self-start sm:self-auto shadow-xs"
        >
          <Download className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          <span>Export Audit Log CSV</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search audit records by module, target or description..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 min-h-[44px]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={actionFilter}
            onChange={e => setActionFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 min-h-[44px] font-medium cursor-pointer"
          >
            <option value="All">All Actions</option>
            <option value="CREATE">CREATE</option>
            <option value="UPDATE">UPDATE</option>
            <option value="DELETE">DELETE</option>
            <option value="PAYMENT">PAYMENT</option>
            <option value="ATTENDANCE">ATTENDANCE</option>
            <option value="MARKS">MARKS</option>
            <option value="BADGE_AWARD">BADGE_AWARD</option>
          </select>

          <select
            value={roleFilter}
            onChange={e => setRoleFilter(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 min-h-[44px] font-medium cursor-pointer"
          >
            <option value="All">All Initiator Roles</option>
            <option value="super_admin">Super Admin</option>
            <option value="institution_admin">Institutional Admin</option>
            <option value="registrar">Registrar</option>
            <option value="teacher">Teacher</option>
            <option value="finance_officer">Finance Officer</option>
          </select>
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs divide-y divide-slate-200 dark:divide-slate-800 min-w-[850px]">
            <thead className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
              <tr>
                <th className="py-3 px-4">Timestamp (UTC)</th>
                <th className="py-3 px-3">Initiator Role</th>
                <th className="py-3 px-3">Action Type</th>
                <th className="py-3 px-3">Module</th>
                <th className="py-3 px-3">Target Record</th>
                <th className="py-3 px-4">Audit Details & Delta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400 dark:text-slate-500">
                    No audit records matching your search criteria.
                  </td>
                </tr>
              ) : (
                filteredLogs.map(log => (
                  <tr key={log.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="py-3.5 px-4 font-mono text-slate-500 dark:text-slate-400 text-[11px] whitespace-nowrap">
                      {log.timestamp}
                    </td>
                    <td className="py-3.5 px-3">
                      <span className="capitalize font-semibold text-slate-800 dark:text-slate-200">
                        {log.role.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-3.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase border ${getActionBadgeColor(
                          log.actionType
                        )}`}
                      >
                        {log.actionType}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 font-medium text-slate-700 dark:text-slate-300">
                      {log.module}
                    </td>
                    <td className="py-3.5 px-3 font-semibold text-slate-900 dark:text-slate-100">
                      {log.targetRecord}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400 leading-snug">
                      {log.details}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="p-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
          <span>{filteredLogs.length} logged state mutations recorded in this session</span>
          <span className="font-mono">Tamper-Proof Verification Log</span>
        </div>
      </div>
    </div>
  );
};
