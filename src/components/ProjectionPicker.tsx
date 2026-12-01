import { projectionGroups } from "../data/projections";

interface Props {
  value: string;
  onChange: (name: string) => void;
}

// A styled box (name, gap, chevron) with the real <select> stretched invisibly
// over it. Clicks and keyboard still go to the native select, but the layout is
// ours: padding sets the space to the border, and --picker-gap in App.css sets
// the space between the name and the chevron. The box hugs the selected name.
export default function ProjectionPicker({ value, onChange }: Props) {
  return (
    <div className="projection-picker">
      <span className="projection-picker-label" aria-hidden="true">
        {value}
      </span>
      <svg
        className="projection-picker-chevron"
        width="10"
        height="6"
        viewBox="0 0 10 6"
        aria-hidden="true"
      >
        <path
          d="M1 1l4 4 4-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <select
        aria-label="projection"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {projectionGroups.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.projections.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
