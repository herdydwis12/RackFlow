export type PullRequestRoleKind = 'admin' | 'spv_qa_prod' | 'operator';

export interface PullRequestLike {
  request_source_role?: string | null;
  requester_dept?: string | null;
}

export interface PullRequestStarTheme {
  kind: PullRequestRoleKind;
  label: string;
  shortLabel: string;
  colorName: string;
  starFill: string;
  starStroke: string;
  borderHex: string;
  bgSoftHex: string;
  badgeBgClass: string;
  badgeTextClass: string;
  solidBgClass: string;
  solidTextClass: string;
  ringClass: string;
  pillBorderClass: string;
  pillBgClass: string;
  pillHoverClass: string;
  rowBgClass: string;
  rowBorderClass: string;
  rowHoverClass: string;
}

/**
 * 3-Color Star Classification:
 * - Admin        -> Emas / Gold  (#F59E0B)
 * - SPV/QA/PROD  -> Biru / Blue  (#2563EB)
 * - Operator     -> Ungu / Violet (#7C3AED)
 */
export function getPullRequestRoleKind(req?: PullRequestLike | null): PullRequestRoleKind {
  if (!req) return 'operator';
  const role = String(req.request_source_role || '').trim().toLowerCase();
  const dept = String(req.requester_dept || '').trim().toUpperCase();
  if (role === 'admin' || dept === 'ADMIN') return 'admin';
  if (role === 'spv_qa_prod' || ['SPV', 'QA', 'PROD'].includes(dept)) return 'spv_qa_prod';
  return 'operator';
}

export const PULL_REQUEST_THEMES: Record<PullRequestRoleKind, PullRequestStarTheme> = {
  admin: {
    kind: 'admin',
    label: 'Admin',
    shortLabel: 'ADM',
    colorName: 'Emas',
    starFill: '#F59E0B',
    starStroke: '#B45309',
    borderHex: '#F59E0B',
    bgSoftHex: '#FFFBEB',
    badgeBgClass: 'bg-[#FEF3C7]',
    badgeTextClass: 'text-[#92400E]',
    solidBgClass: 'bg-[#D97706]',
    solidTextClass: 'text-white',
    ringClass: 'ring-2 ring-[#F59E0B]/85',
    pillBorderClass: 'border-[#F59E0B]',
    pillBgClass: 'bg-[#FFFBEB]',
    pillHoverClass: 'hover:bg-[#FEF3C7]',
    rowBgClass: 'bg-[#FFFBEB]',
    rowBorderClass: 'border-[#FDE68A]',
    rowHoverClass: 'hover:bg-[#FEF3C7]',
  },
  spv_qa_prod: {
    kind: 'spv_qa_prod',
    label: 'SPV / QA / PROD',
    shortLabel: 'SPV',
    colorName: 'Biru',
    starFill: '#2563EB',
    starStroke: '#1D4ED8',
    borderHex: '#3B82F6',
    bgSoftHex: '#EFF6FF',
    badgeBgClass: 'bg-[#DBEAFE]',
    badgeTextClass: 'text-[#1E40AF]',
    solidBgClass: 'bg-[#2563EB]',
    solidTextClass: 'text-white',
    ringClass: 'ring-2 ring-[#2563EB]/85',
    pillBorderClass: 'border-[#3B82F6]',
    pillBgClass: 'bg-[#EFF6FF]',
    pillHoverClass: 'hover:bg-[#DBEAFE]',
    rowBgClass: 'bg-[#EFF6FF]',
    rowBorderClass: 'border-[#BFDBFE]',
    rowHoverClass: 'hover:bg-[#DBEAFE]',
  },
  operator: {
    kind: 'operator',
    label: 'Operator Muat',
    shortLabel: 'OP',
    colorName: 'Ungu',
    starFill: '#7C3AED',
    starStroke: '#5B21B6',
    borderHex: '#8B5CF6',
    bgSoftHex: '#F5F3FF',
    badgeBgClass: 'bg-[#F3E8FF]',
    badgeTextClass: 'text-[#6B21A8]',
    solidBgClass: 'bg-[#7C3AED]',
    solidTextClass: 'text-white',
    ringClass: 'ring-2 ring-[#7C3AED]/85',
    pillBorderClass: 'border-[#8B5CF6]',
    pillBgClass: 'bg-[#F5F3FF]',
    pillHoverClass: 'hover:bg-[#EDE9FE]',
    rowBgClass: 'bg-[#F5F3FF]',
    rowBorderClass: 'border-[#DDD6FE]',
    rowHoverClass: 'hover:bg-[#EDE9FE]',
  },
};

export function getPullRequestTheme(req?: PullRequestLike | null): PullRequestStarTheme {
  return PULL_REQUEST_THEMES[getPullRequestRoleKind(req)];
}
