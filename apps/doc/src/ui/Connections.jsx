import React, { useEffect, useState } from "react";

// How a revision connects to everything around it, as a tree that reads top
// to bottom. It fits a phone screen, where the wide map doesn't.
export const KIND = {
  rev: { color: "var(--teal)", label: "Revision" },
  more: { color: "var(--mute)", label: "Revisions" },
  eco: { color: "var(--amber)", label: "Customer ECO" },
  file: { color: "var(--blue)", label: "File" },
  contract: { color: "var(--ink2)", label: "Contract" },
  customer: { color: "var(--ink2)", label: "Customer" },
};

export function useNarrow(px = 700) {
  const q = typeof window !== "undefined" && window.matchMedia ? window.matchMedia(`(max-width: ${px}px)`) : null;
  const [narrow, setNarrow] = useState(q ? q.matches : false);
  useEffect(() => {
    if (!q) return undefined;
    const on = () => setNarrow(q.matches);
    q.addEventListener ? q.addEventListener("change", on) : q.addListener(on);
    return () => (q.removeEventListener ? q.removeEventListener("change", on) : q.removeListener(on));
  }, []); // eslint-disable-line
  return narrow;
}

function Node({ n, onPick, note }) {
  const k = KIND[n.kind];
  return (
    <button className={"ot-node" + (n.center ? " center" : "")} style={{ borderLeftColor: k.color }} onClick={() => onPick && onPick(n)} disabled={!n.ref && !n.center}>
      {note !== "" && <span className="ot-k" style={{ color: k.color }}>{note || k.label}</span>}
      <b>{n.label}</b>
      {n.sub && <span className="mute small">{n.sub}</span>}
    </button>
  );
}

export function OntologyTree({ g, onPick }) {
  const center = g.nodes.find((n) => n.center);
  if (!center) return null;
  const byId = Object.fromEntries(g.nodes.map((n) => [n.id, n]));
  const to = (from, label) => g.edges.filter((e) => e.from === from && (!label || e.label === label)).map((e) => byId[e.to]).filter(Boolean);
  const fromTo = (target, label) => g.edges.filter((e) => e.to === target && (!label || e.label === label)).map((e) => byId[e.from]).filter(Boolean);

  const earlier = to(center.id, "revises");
  const older = earlier.flatMap((n) => to(n.id, "revises"));
  const later = fromTo(center.id, "revises");
  const ecos = to(center.id, "implements");
  const files = to(center.id, "has file");
  const loose = files.filter((f) => !g.edges.some((e) => e.from === f.id && e.label === "for"));
  const contract = to(center.id, "under");
  const customers = [...to(center.id, "for"), ...contract.flatMap((c) => to(c.id, "with"))];

  const Group = ({ title, children }) => (
    <div className="ot-group">
      <div className="ot-h">{title}</div>
      <div className="ot-kids">{children}</div>
    </div>
  );
  return (
    <div className="ot">
      <Node n={center} onPick={onPick} note="This revision" />
      {(later.length > 0 || earlier.length > 0) && (
        <Group title="Revisions">
          {later.map((n) => <Node key={n.id} n={n} onPick={onPick} note="Newer revision" />)}
          {earlier.map((n) => <Node key={n.id} n={n} onPick={onPick} note="Revises" />)}
          {older.map((n) => <Node key={n.id} n={n} onPick={onPick} note="Before that" />)}
        </Group>
      )}
      {ecos.length > 0 && (
        <Group title="Customer ECOs it implements">
          {ecos.map((e) => {
            const kids = fromTo(e.id, "for");
            return (
              <div key={e.id}>
                <Node n={e} onPick={onPick} note="" />
                {kids.length > 0 && <div className="ot-kids inner">{kids.map((f) => <Node key={f.id} n={f} onPick={onPick} note="File for this ECO" />)}</div>}
              </div>
            );
          })}
        </Group>
      )}
      {loose.length > 0 && <Group title="Files">{loose.map((f) => <Node key={f.id} n={f} onPick={onPick} note="" />)}</Group>}
      {contract.length > 0 && <Group title="Contract">{contract.map((c) => <Node key={c.id} n={c} onPick={onPick} note="" />)}</Group>}
      {customers.length > 0 && <Group title="Customer">{customers.map((c) => <Node key={c.id} n={c} onPick={onPick} note="" />)}</Group>}
    </div>
  );
}
