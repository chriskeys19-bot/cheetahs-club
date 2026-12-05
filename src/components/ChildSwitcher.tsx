export function ChildSwitcher({
  subjectId,
  options,
  onChange,
  placement,
}: {
  subjectId: string | null
  options: { id: string; label: string }[]
  onChange: (id: string) => void
  placement: 'header' | 'menu'
}) {
  if (options.length < 1 || !subjectId) return null
  const current = options.find((option) => option.id === subjectId)
  const label = current?.label ?? 'Player'
  return (
    <label className={placement === 'header' ? 'child-switch child-switch-header' : 'child-switch child-switch-menu'}>
      <span className="child-switch-label">Viewing</span>
      <select
        aria-label={`Viewing ${label}`}
        value={subjectId}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}
