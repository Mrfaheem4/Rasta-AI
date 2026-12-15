import React from "react";

export function StampBar({ stamp }) {
  return <div className="stamp" aria-label="Group stamp">{stamp || "Loading group stamp…"}</div>;
}
