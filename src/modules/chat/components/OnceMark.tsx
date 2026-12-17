import React from "react";

/** The view-once mark: a "1" in a dashed circle (filled when on; [ink] is the "1" on the filled circle). */
export const OnceMark: React.FC<{ on?: boolean; size?: number; ink?: string }> = ({ on = false, size = 22, ink = "#fff" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeDasharray={on ? undefined : "3.2 2.4"} />
    <text x="12" y="16.2" textAnchor="middle" fontSize="11.5" fontWeight="700" fontFamily="Inter, system-ui, sans-serif" fill={on ? ink : "currentColor"}>
      1
    </text>
  </svg>
);
