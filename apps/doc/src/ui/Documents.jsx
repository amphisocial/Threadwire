import React from "react";
import { useApp } from "./common.jsx";
import SearchPage from "./Search.jsx";
import Browse from "./Browse.jsx";
import Work from "./Work.jsx";

// Documents: one place to find anything. Search on top, then the saved views
// and your own lists as a row of choices.
export default function Documents({ route }) {
  const { state, user, go } = useApp();
  const objs = Object.values(state.objects);
  const counts = {
    checkedout: objs.filter((o) => o.checkedOutBy === user.id && !o.deleted).length,
    favorites: objs.filter((o) => (o.favoritesBy || []).includes(user.id) && !o.deleted).length,
  };
  const page = route.page;
  const sub = route.rest[0];
  const on = (p, s) => page === p && (s === undefined || sub === s);
  const Pill = ({ p, s, label, n }) => (
    <button className={"pill" + (on(p, s) ? " on" : "")} onClick={() => (s === undefined ? go(p) : go(p, s))}>
      {label}{n ? <span className="n">{n}</span> : null}
    </button>
  );
  let body;
  if (page === "view") body = <Browse viewId={sub} path={route.rest.slice(1)} />;
  else if (page === "work") body = <Work tab={sub || "recent"} />;
  else body = <SearchPage initial={page === "search" ? sub || "" : ""} />;
  return (
    <div>
      <div className="pills">
        <Pill p="search" label="Search" />
        <Pill p="work" s="recent" label="Recent" />
        <Pill p="work" s="favorites" label="Favorites" n={counts.favorites} />
        <Pill p="work" s="checkedout" label="Checked out to me" n={counts.checkedout} />
        {state.views.filter((v) => !["v_customers"].includes(v.id)).map((v) => <Pill key={v.id} p="view" s={v.id} label={v.name} />)}
      </div>
      {body}
    </div>
  );
}
