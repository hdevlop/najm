interface Props {
  paths: string[];
  /** Why an item was left where it is, by path. */
  reasons?: Record<string, string>;
}

export function PathList({ paths, reasons = {} }: Props) {
  return (
    <div className="max-h-48 overflow-auto rounded-lg border border-white/5 bg-bg-elev-1 p-2 text-xs text-txt-muted">
      {paths.map((path) => (
        <div key={path}>
          <div className="truncate">{path}</div>
          {reasons[path] && <div className="text-red-400">{reasons[path]}</div>}
        </div>
      ))}
    </div>
  );
}
