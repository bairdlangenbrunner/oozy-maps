import type { ExportKind } from "../lib/squareExport";

interface Props {
  paused: boolean;
  onTogglePause: () => void;
  onReset: () => void;
  onRandomize: () => void;
  /** The export being rendered and how far along it is, or null when idle. */
  exporting: { kind: ExportKind; progress: number } | null;
  onSave: (kind: ExportKind) => void;
}

export default function Controls({
  paused,
  onTogglePause,
  onReset,
  onRandomize,
  exporting,
  onSave,
}: Props) {
  const saveButton = (kind: ExportKind) => (
    <button className="control-btn" onClick={() => onSave(kind)} disabled={exporting !== null}>
      {exporting?.kind === kind ? `rendering ${Math.round(exporting.progress * 100)}%` : `save ${kind}`}
    </button>
  );
  return (
    <div className="controls">
      <div className="controls-row">
        <button className="control-btn pause-play-btn" onClick={onTogglePause}>
          {paused ? "play" : "pause"}
        </button>
        <button className="control-btn" onClick={onReset}>
          reset
        </button>
        <button className="control-btn" onClick={onRandomize}>
          randomize
        </button>
        {saveButton("gif")}
        {saveButton("mp4")}
      </div>
    </div>
  );
}
