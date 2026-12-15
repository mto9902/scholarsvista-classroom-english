import type { ReactNode } from 'react';

interface HeaderBarProps {
  left: ReactNode;
  center: string;
  right?: ReactNode;
}

export function HeaderBar({ left, center, right }: HeaderBarProps) {
  return (
    <header id="bar">
      {left}
      <div className="counter">{center}</div>
      <div className="tools">{right}</div>
    </header>
  );
}
