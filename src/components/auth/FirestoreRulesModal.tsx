import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  X,
  Copy,
  Check,
  ExternalLink,
  Flame,
  FileCode2,
  CheckCircle2,
} from 'lucide-react';

import FIRESTORE_RULES_RAW from '../../../firestore.rules?raw';

export const FIRESTORE_RULES_CONTENT = FIRESTORE_RULES_RAW;

export const FirestoreRulesModal: React.FC = () => {
  const { isRulesModalOpen, setIsRulesModalOpen, firestoreConnected, firestoreStatusMsg } = useAuth();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isRulesModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsRulesModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isRulesModalOpen, setIsRulesModalOpen]);

  if (!isRulesModalOpen) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(FIRESTORE_RULES_CONTENT);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150"
      onClick={() => setIsRulesModalOpen(false)}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-3xl overflow-hidden my-auto flex flex-col max-h-[90vh]"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-5 sm:p-6 pb-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
              <Flame className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 id="rules-modal-title" className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
                  Firebase Firestore Security Rules
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                  Multi-Tenant Hardened RBAC
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Configured for <strong className="font-mono text-slate-700 dark:text-slate-300">grafino-ems</strong> with Tenant Isolation, Append-Only Ledgers &amp; Student Privacy
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsRulesModalOpen(false)}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Close rules modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 sm:px-6 py-3 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${firestoreConnected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            <span className="font-medium text-slate-700 dark:text-slate-300">
              {firestoreStatusMsg}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="https://console.firebase.google.com/project/grafino-ems/firestore/rules"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 font-semibold text-xs border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer"
            >
              <span>Open Firebase Console Rules</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs shadow-xs transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                  <span>Copied to Clipboard!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Rules</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto flex-1">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2 font-mono">
            <div className="flex items-center gap-1.5">
              <FileCode2 className="w-4 h-4 text-indigo-500" />
              <span>firestore.rules</span>
            </div>
            <span>Rules Version 2 • Strict Tenant Isolation &amp; Append-Only Audit</span>
          </div>

          <pre className="p-4 rounded-xl bg-slate-950 text-slate-200 font-mono text-[11px] leading-relaxed overflow-x-auto border border-slate-800 shadow-inner">
            <code>{FIRESTORE_RULES_CONTENT}</code>
          </pre>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Active Tenant Isolation</span>
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">All collections enforce sameActiveTenant(institutionId), blocking deactivated campuses while preserving Super Admin recovery access.</p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Immutable Receipts &amp; Audit Logs</span>
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">Audit logs and fee payment receipts are strictly append-only (no edits or deletions permitted).</p>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
              <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Immutable ID Class In-Charge</span>
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-1">In-Charge authorization checks immutable uid/staffId only, never mutable displayName.</p>
            </div>
          </div>
        </div>

        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span>File saved in project root at <code className="font-mono text-slate-700 dark:text-slate-300">/firestore.rules</code></span>
          <button
            type="button"
            onClick={() => setIsRulesModalOpen(false)}
            className="px-3 py-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer font-medium"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
