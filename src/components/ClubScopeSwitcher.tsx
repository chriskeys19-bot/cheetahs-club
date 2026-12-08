export function ClubScopeSwitcher({
  clubWide,
  mineLabel,
  onChange,
  placement,
}: {
  clubWide: boolean
  mineLabel: string
  onChange: (clubWide: boolean) => void
  placement: 'header' | 'menu'
}) {
  return (
    <label className={placement === 'header' ? 'child-switch child-switch-header' : 'child-switch child-switch-menu'}>
      <span className="child-switch-label">View</span>
      <select
        aria-label="Which part of the club to show"
        value={clubWide ? 'club' : 'side'}
        onChange={(event) => onChange(event.target.value === 'club')}
      >
        <option value="side">{mineLabel}</option>
        <option value="club">Whole club</option>
      </select>
    </label>
  )
}
