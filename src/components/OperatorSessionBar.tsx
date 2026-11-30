import { useState, type FormEvent } from 'react';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import type { OperatorAuthStatus } from '../shared/types';

interface OperatorSessionBarProps {
  authStatus: OperatorAuthStatus | null;
  onAuthChange: (nextStatus: OperatorAuthStatus) => void;
  compact?: boolean;
}

export function OperatorSessionBar({
  authStatus,
  onAuthChange,
  compact = false,
}: OperatorSessionBarProps) {
  const [operatorName, setOperatorName] = useState(
    authStatus?.operatorName || 'A. Adeniyi'
  );
  const [passcode, setPasscode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!authStatus) {
    return null;
  }

  if (authStatus.authenticated) {
    return (
      <div className="rounded-md border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-emerald-900 min-w-0">
          <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-700" />
          <span className="truncate">
            Verified operator session:{' '}
            <strong className="font-semibold">{authStatus.operatorName}</strong>
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            api.logoutOperator();
            onAuthChange({ ...authStatus, authenticated: false });
          }}
          className="text-xs font-medium text-emerald-900 underline shrink-0 cursor-pointer"
        >
          Lock
        </button>
      </div>
    );
  }

  const isClaimFlow = !authStatus.configured;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (isClaimFlow) {
        const res = await api.claimOperatorAccess({
          operatorName: operatorName.trim(),
          passcode,
        });
        setPasscode('');
        onAuthChange(res.authStatus);
      } else {
        const res = await api.loginOperator({
          operatorName: authStatus?.envManaged ? operatorName.trim() : undefined,
          passcode,
        });
        setPasscode('');
        onAuthChange(res.authStatus);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to unlock operator session'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="rounded-md border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5"
    >
      <div className="flex items-start gap-2 text-xs text-amber-950">
        {isClaimFlow ? (
          <KeyRound className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
        ) : (
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
        )}
        <div>
          <p className="font-semibold">
            {isClaimFlow
              ? 'First-Run Setup: Claim Operator Access'
              : 'Operator Session Locked'}
          </p>
          <p className="text-amber-900 mt-0.5">
            {isClaimFlow
              ? 'Set an operator name and passcode (min 6 characters) to authorize approvals, scans, and protected actions.'
              : 'Enter your operator passcode to unlock approval decisions, record submissions, and guarded execution.'}
          </p>
        </div>
      </div>

      {error && <p className="text-xs text-red-700 font-medium">{error}</p>}

      <div
        className={`flex flex-col gap-2 ${
          compact ? 'sm:flex-row' : 'md:flex-row'
        } items-stretch sm:items-center`}
      >
        {(isClaimFlow || authStatus.envManaged) && (
          <input
            type="text"
            required
            value={operatorName}
            onChange={(e) => setOperatorName(e.target.value)}
            placeholder="Operator name"
            className="h-8 px-2.5 text-xs bg-white border border-amber-300 rounded-md text-slate-900 sm:w-40"
          />
        )}
        <input
          type="password"
          required
          minLength={isClaimFlow ? 6 : 1}
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
          placeholder={isClaimFlow ? 'Create passcode (6+ chars)' : 'Operator passcode'}
          className="h-8 px-2.5 text-xs bg-white border border-amber-300 rounded-md text-slate-900 flex-1 min-w-0"
        />
        <button
          type="submit"
          disabled={busy}
          className="h-8 px-3.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {busy
            ? 'Verifying...'
            : isClaimFlow
              ? 'Claim & Unlock'
              : 'Unlock Session'}
        </button>
      </div>
    </form>
  );
}
