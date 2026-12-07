import { roleLabel, type ClubRole } from '../lib/types.ts'

export function RoleBadge({ role, label }: { role: ClubRole | null; label?: string }) {
  if (label) {
    return <span className="role-badge role-member">{label}</span>
  }
  if (!role) {
    return <span className="role-badge role-pending">Member</span>
  }
  return <span className={`role-badge role-${role}`}>{roleLabel(role)}</span>
}
