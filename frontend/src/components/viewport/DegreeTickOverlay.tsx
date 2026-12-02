import React, { useMemo } from "react";

interface DegreeTickOverlayProps {
  visible?: boolean;
}

export const DegreeTickOverlay: React.FC<DegreeTickOverlayProps> = ({
  visible = true,
}) => {
  const ticks = useMemo(() => {
    const items: Array<{
      deg: number;
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      isMajor: boolean;
      isCardinal: boolean;
      lx: number;
      ly: number;
    }> = [];

    const cx = 500;
    const cy = 500;
    const baseR = 390;

    for (let deg = 0; deg < 360; deg += 10) {
      const rad = ((deg - 90) * Math.PI) / 180;
      const isMajor = deg % 30 === 0;
      const isCardinal = deg % 90 === 0;
      const innerR = baseR - (isCardinal ? 14 : isMajor ? 9 : 4);
      const outerR = baseR + (isCardinal ? 8 : 0);
      const labelR = baseR + 22;

      items.push({
        deg,
        x1: cx + Math.cos(rad) * innerR,
        y1: cy + Math.sin(rad) * innerR,
        x2: cx + Math.cos(rad) * outerR,
        y2: cy + Math.sin(rad) * outerR,
        isMajor,
        isCardinal,
        lx: cx + Math.cos(rad) * labelR,
        ly: cy + Math.sin(rad) * labelR,
      });
    }
    return items;
  }, []);

  if (!visible) return null;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 1000 1000"
      preserveAspectRatio="xMidYMid meet"
      className="pointer-events-none absolute inset-0 z-10 h-full w-full select-none"
    >
      {/* Primary concentric CAD datum ring */}
      <circle
        cx="500"
        cy="500"
        r="390"
        fill="none"
        stroke="var(--hud-border-struct)"
        strokeWidth="1"
        className="hud-theme-transition"
      />
      <circle
        cx="500"
        cy="500"
        r="436"
        fill="none"
        stroke="var(--hud-border-struct)"
        strokeWidth="1"
        strokeDasharray="3 9"
        opacity="0.7"
        className="hud-theme-transition"
      />

      {/* Cardinal datum crosshairs */}
      <line
        x1="76"
        y1="500"
        x2="132"
        y2="500"
        stroke="var(--hud-border-struct)"
        strokeWidth="1"
      />
      <line
        x1="868"
        y1="500"
        x2="924"
        y2="500"
        stroke="var(--hud-border-struct)"
        strokeWidth="1"
      />
      <line
        x1="500"
        y1="76"
        x2="500"
        y2="132"
        stroke="var(--hud-border-struct)"
        strokeWidth="1"
      />
      <line
        x1="500"
        y1="868"
        x2="500"
        y2="924"
        stroke="var(--hud-border-struct)"
        strokeWidth="1"
      />

      {/* Degree ticks */}
      {ticks.map((t) => (
        <g key={t.deg}>
          <line
            x1={t.x1}
            y1={t.y1}
            x2={t.x2}
            y2={t.y2}
            stroke={
              t.isCardinal
                ? "var(--hud-accent)"
                : t.isMajor
                  ? "var(--hud-hairline)"
                  : "var(--hud-hairline-dim)"
            }
            strokeWidth="1"
            className="hud-theme-transition"
          />
          {t.isCardinal && (
            <text
              x={t.lx}
              y={t.ly}
              textAnchor="middle"
              dominantBaseline="central"
              fill="var(--hud-accent)"
              fontSize="14"
              fontFamily="JetBrains Mono, Consolas, monospace"
              letterSpacing="1.5"
              opacity="0.85"
            >
              {String(t.deg).padStart(3, "0")}°
            </text>
          )}
        </g>
      ))}
    </svg>
  );
};
