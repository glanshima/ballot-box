export function LiveIndicator({ active }: { active: boolean }) {
  return (
    <span className="bb-live-indicator" data-live={active} aria-hidden="true">
      {active && <span className="bb-live-ping" />}
      <span className="bb-live-dot" />
    </span>
  );
}
