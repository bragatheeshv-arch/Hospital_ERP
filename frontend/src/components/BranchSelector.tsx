import { useQuery } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';
import { API_V1, http } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { BranchDto } from '../types/domain';

export function BranchSelector() {
  const { currentBranchId, setCurrentBranchId } = useAuth();

  const { data, isLoading, isError } = useQuery({
    queryKey: ['branches', 'accessible'],
    queryFn: () => http.get<BranchDto[]>(`${API_V1}/branches/accessible`),
    staleTime: 5 * 60_000,
  });

  const branches = data ?? [];

  // A single accessible branch needs no switcher; a failed lookup stays quiet
  // because the header is not the place to surface a branch-directory error.
  if (!isLoading && (isError || branches.length <= 1)) return null;

  const selected =
    currentBranchId !== null
      ? branches.find((branch) => branch.id === currentBranchId)
      : undefined;

  return (
    <div className="relative w-full sm:w-64">
      <Building2
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
        aria-hidden="true"
      />
      <select
        aria-label="Active branch"
        disabled={isLoading}
        value={selected ? String(selected.id) : ''}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next) && next > 0) setCurrentBranchId(next);
        }}
        className="select-field h-9 pl-9 text-sm"
      >
        <option value="" disabled>
          {isLoading ? 'Loading branches…' : 'Select branch…'}
        </option>
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>
            {branch.name} · {branch.code}
          </option>
        ))}
      </select>
    </div>
  );
}

export default BranchSelector;
