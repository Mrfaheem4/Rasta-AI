import React from "react";

export function StampBar({ stamp }) {
  return <div className="stamp" aria-label="Group stamp" title={stamp}>{stamp || "Loading group stamp…"}</div>;
}
