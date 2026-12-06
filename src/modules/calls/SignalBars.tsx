import React from "react";
import { QUALITY_TEXT, Quality } from "./callQuality";

/** Three small bars for a connection's quality: green good, amber fair, red poor, grey reconnecting. */
const SignalBars: React.FC<{ level: Quality | null | undefined; className?: string }> = ({ level, className }) => {
  if (level === null || level === undefined) return null;
  const text = `Connection: ${QUALITY_TEXT[level]}`;
  return (
    <span className={`hdsig is-q${level}${className ? ` ${className}` : ""}`} role="img" aria-label={text} title={text}>
      <b className={level >= 1 ? "is-lit" : undefined} />
      <b className={level >= 2 ? "is-lit" : undefined} />
      <b className={level >= 3 ? "is-lit" : undefined} />
    </span>
  );
};

export default SignalBars;
