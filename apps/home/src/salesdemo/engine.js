/* =========================================================================
   Sales demo search engine, shared by every customer demo.

   Pure functions over a customer config (see customers/callaway.js), so it
   runs the same in the browser and in Node tests. It understands:
   - part numbers and install-sheet numbers (203.67.2501, 903.67.9852B)
   - vehicles, years ('89, 1989) and trims or options (Z06, NPP, LS3)
   - everyday words for parts (belt -> serpentine, wing -> spoiler)
   - small typos (wastgate -> wastegate)
   and says, for each part, whether it fits the customer's car.
   ========================================================================= */

const STOP = new Set(
  ("a an the and or of to for on in with without w/o is are was be do does did can could would will should " +
    "i me my mine you your we our it its this that these those there here which what who how where when " +
    "any some have has need needs want looking find show get got fit fits fitting fitment work works " +
    "part parts piece pieces car cars vehicle callaway corvette vette please thanks hi hello tell about " +
    "keep keeps still also just only one ones new right good best").split(/\s+/)
);
const SHEET_WORDS = ["install sheet", "instruction sheet", "instructions", "installation", "install guide", "sheet", "how to install"];
const SERVICE_WORDS = ["install it", "can you install", "installed", "installation service", "book", "appointment", "service", "maintenance", "tune", "tuning", "shop", "performance center", "labor", "labour", "bring it in", "fix it"];

export function norm(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201c\u201d\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hasWord = (text, w) => new RegExp("(^|[^a-z0-9])" + esc(w) + "($|[^a-z0-9])").test(text);
const cut = (text, w) => text.replace(new RegExp("(^|[^a-z0-9])" + esc(w) + "(?=$|[^a-z0-9])", "g"), "$1 ");

function editDistance1(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

const pnKey = (s) => norm(s).replace(/[^0-9a-z]/g, "");

// Does a typed number match a part number, including ranges like 220.50.6310-6314?
export function pnMatches(partPn, typed) {
  if (!partPn) return false;
  const t = pnKey(typed), k = pnKey(partPn);
  if (k === t || (t.length >= 7 && k.startsWith(t))) return true;
  const m = norm(partPn).match(/^(\d{3}\.\d{2}\.)(\d{4})-(\d{4})$/);
  const n = norm(typed).match(/^(\d{3}\.\d{2}\.)(\d{4})$/);
  return !!(m && n && m[1] === n[1] && +n[2] >= +m[2] && +n[2] <= +m[3]);
}

/* ------------------------------------------------------------ parsing */
export function parseQuery(q, cfg) {
  let text = " " + norm(q) + " ";
  const out = { raw: q, pn: null, year: null, vehicle: null, trims: [], terms: [], wantsSheet: false, wantsService: false };

  const pn = text.match(/\b(\d{3}\.\d{2}\.\d{4}[a-z]?)\b/);
  if (pn) { out.pn = pn[1]; text = text.replace(pn[0], " "); }

  for (const w of SHEET_WORDS) if (hasWord(text, w)) { out.wantsSheet = true; text = cut(text, w); }
  for (const w of SERVICE_WORDS) if (hasWord(text, w)) out.wantsService = true;

  // years: 1989, '89, 89 (only next to a car word or on its own as a short number)
  const y4 = text.match(/\b(19[5-9]\d|20[0-3]\d)\b/);
  const y2 = text.match(/(?:^|\s)'(\d{2})\b/) || text.match(/\b(\d{2})\s+(?:corvette|vette|c[4-8]|camaro|z06|twin turbo|cttc)\b/);
  if (y4) { out.year = +y4[1]; text = text.replace(y4[0], " "); }
  else if (y2) { const n = +y2[1]; out.year = n > 40 ? 1900 + n : 2000 + n; text = text.replace(y2[0], " "); }

  // vehicles: longest phrase first so "c4 twin turbo" beats "c4"
  const vWords = [];
  for (const v of cfg.vehicles || []) for (const w of v.words || []) vWords.push([w, v.key]);
  vWords.sort((a, b) => b[0].length - a[0].length);
  for (const [w, key] of vWords) {
    if (hasWord(text, w)) { if (!out.vehicle) out.vehicle = key; text = cut(text, w); }
  }
  if (!out.vehicle && out.year) {
    // a year with no model ("2002 Corvette", "my 2010") picks the generation built that year
    const fam = (cfg.yearFamily || []).map((k) => (cfg.vehicles || []).find((v) => v.key === k)).filter(Boolean);
    const hit = fam.find((v) => out.year >= v.years[0] && out.year <= v.years[1]);
    if (hit) out.vehicle = hit.key;
  }

  const tWords = [];
  for (const t of cfg.trims || []) for (const w of t.words || []) tWords.push([w, t.key]);
  tWords.sort((a, b) => b[0].length - a[0].length);
  for (const [w, key] of tWords) {
    if (hasWord(text, w)) { if (!out.trims.includes(key)) out.trims.push(key); text = cut(text, w); }
  }

  // multi-word synonyms first, then single words
  const syn = cfg.synonyms || {};
  for (const k of Object.keys(syn).filter((k) => k.includes(" "))) {
    if (hasWord(text, k)) { out.terms.push({ t: k, alts: syn[k] }); text = cut(text, k); }
  }
  for (const raw of text.replace(/[^a-z0-9'"\-/ ]/g, " ").split(/\s+/)) {
    const t = raw.replace(/^['"-]+|['"-]+$/g, "").replace(/'s$/, "");
    if (!t || t.length < 2 || STOP.has(t) || /^\d+$/.test(t)) continue;
    out.terms.push({ t, alts: syn[t] || syn[t.replace(/s$/, "")] || [] });
  }
  return out;
}

/* ------------------------------------------------------------ fitment */
const RANK = { fits: 3, check: 2, no: 1, none: 0 };

export function fitStatus(part, car, cfg) {
  if (!car || !car.vehicle) return { status: "none", reason: "" };
  const vdef = (key) => (cfg.vehicles || []).find((v) => v.key === key) || { label: key };
  const tlabel = (keys) => keys.map((k) => ((cfg.trims || []).find((t) => t.key === k) || { label: k }).label).join(" or ");
  const trims = car.trims || [];
  let best = { status: "none", reason: "" };
  const take = (s) => { if (RANK[s.status] > RANK[best.status]) best = s; };

  for (const f of part.fits || []) {
    const fv = vdef(f.v);
    let direct = f.v === car.vehicle;
    let viaParent = !direct && fv.parent === car.vehicle;
    if (!direct && !viaParent) continue;
    const yr = f.y ? (f.y[0] === f.y[1] ? String(f.y[0]) : f.y[0] + "-" + f.y[1]) : "";
    if (car.year && f.y && (car.year < f.y[0] || car.year > f.y[1])) {
      take({ status: "no", reason: "for " + yr + " only" });
      continue;
    }
    if (viaParent) { take({ status: "check", reason: "only for the " + fv.label }); continue; }
    if (f.only && f.only.length) {
      if (trims.some((t) => f.only.includes(t))) take({ status: "fits", reason: "" });
      else take({ status: "check", reason: "needs " + tlabel(f.only) });
      continue;
    }
    if (f.not && f.not.length) {
      const clash = trims.filter((t) => f.not.includes(t));
      if (clash.length) take({ status: "no", reason: "not for " + tlabel(clash) });
      else if (trims.length) take({ status: "fits", reason: "" });
      else take({ status: "check", reason: "not for " + tlabel(f.not) });
      continue;
    }
    take({ status: "fits", reason: "" });
  }
  return best;
}

/* ------------------------------------------------------------ scoring */
function fieldsOf(part, cfg) {
  const cat = (cfg.categories || []).find((c) => c.key === part.cat);
  return [
    [norm(part.name), 3],
    [norm((part.tags || []).join(" | ")), 2],
    [norm(cat ? cat.label : ""), 1],
    [norm(part.note || ""), 1],
  ];
}

function termScore(term, fields) {
  let best = 0;
  const check = (w, weight) => {
    for (const [text, fw] of fields) {
      if (!text) continue;
      if (hasWord(text, w)) { best = Math.max(best, fw * weight); continue; }
      if (w.length >= 3 && new RegExp("(^|[^a-z0-9])" + esc(w)).test(text)) { best = Math.max(best, fw * weight * 0.8); continue; }
      if (w.length >= 5 && !w.includes(" ")) {
        for (const tok of text.split(/[^a-z0-9']+/)) {
          if (tok.length >= 4 && editDistance1(w, tok)) { best = Math.max(best, fw * weight * 0.7); break; }
        }
      }
    }
  };
  check(term.t, 1);
  if (term.t.endsWith("s") && term.t.length > 3) check(term.t.slice(0, -1), 1);
  for (const a of term.alts || []) check(norm(a), 0.6);
  return best;
}

export function search(q, cfg, myCar) {
  const p = parseQuery(q, cfg);
  const car = {
    vehicle: p.vehicle || (myCar && myCar.vehicle) || null,
    year: p.year || (p.vehicle ? null : myCar && myCar.year) || null,
    trims: p.trims.length ? p.trims : (p.vehicle ? [] : (myCar && myCar.trims) || []),
  };
  const out = [];
  let hidden = 0;
  for (const part of cfg.catalogue || []) {
    let score = 0;
    if (p.pn) {
      const k = pnKey(p.pn), sk = pnKey(part.sheet || "");
      if (pnMatches(part.pn, p.pn)) score += 100;
      else if (sk && (sk === k || sk.startsWith(k) || k.startsWith(sk))) score += 80;
      else continue;
    }
    let matched = 0;
    if (p.terms.length) {
      const fields = fieldsOf(part, cfg);
      for (const t of p.terms) {
        const s = termScore(t, fields);
        if (s > 0) { matched++; score += s; }
      }
      if (!matched && !p.pn) continue;
      score += matched * 4; // parts that match more of the words come first
    } else if (!p.pn && !car.vehicle) {
      continue; // nothing to go on
    }
    const fit = fitStatus(part, car, cfg);
    if (car.vehicle) {
      if (fit.status === "none") continue;
      if (fit.status === "no") { hidden++; if (!p.pn) { out.push({ part, score: score - 50, fit, hiddenByFit: true }); continue; } }
      score += RANK[fit.status] * 3;
    }
    out.push({ part, score, fit, matched });
  }
  out.sort((a, b) => b.score - a.score || a.part.name.localeCompare(b.part.name));
  const shown = out.filter((r) => !r.hiddenByFit);
  const ruledOut = out.filter((r) => r.hiddenByFit);
  return { parsed: p, car, results: shown, ruledOut, hidden };
}

// Services whose words appear in the question. `strong` marks a service the
// question can only mean (a phrase like "oil change", or a word no part uses).
export function matchServices(q, cfg) {
  const text = " " + norm(q) + " ";
  const list = (cfg.services && cfg.services.list) || [];
  const partWords = " " + (cfg.catalogue || []).map((p) => norm(p.name + " " + (p.tags || []).join(" "))).join(" ") + " ";
  return list
    .map((s) => {
      const hits = (s.tags || []).map(norm).filter((t) => hasWord(text, t) || hasWord(text, t.replace(/s$/, "")));
      const strong = hits.some((t) => t.includes(" ") || !hasWord(partWords, t));
      return { ...s, n: hits.length, strong };
    })
    .filter((x) => x.n > 0)
    .sort((a, b) => b.strong - a.strong || b.n - a.n);
}

/* ------------------------------------------------------------ assistant */
const money = (n) => "$" + n.toFixed(2);

export function carLabel(car, cfg) {
  if (!car || !car.vehicle) return "";
  const v = (cfg.vehicles || []).find((x) => x.key === car.vehicle);
  const t = (car.trims || []).map((k) => ((cfg.trims || []).find((x) => x.key === k) || { label: k }).label);
  return [car.year, v ? v.label : car.vehicle, t.join(" ")].filter(Boolean).join(" ");
}

function partLine(r) {
  const p = r.part;
  const bits = [p.name + (p.pn ? " (P/N " + p.pn + ")" : "")];
  if (r.fit && r.fit.status === "check" && r.fit.reason) bits.push("check fitment, " + r.fit.reason);
  if (p.price) bits.push(money(p.price) + (p.stock === "out" ? ", out of stock on the store" : ""));
  else if (p.stock === "out") bits.push("out of stock on the store");
  return bits.join(", ");
}

// A grounded answer built only from the catalogue. Used when the live model
// isn't reachable (not signed in, offline), and as the facts the model gets.
export function localAnswer(question, cfg, myCar) {
  const res = search(question, cfg, myCar);
  const { parsed: p, car } = res;
  const who = carLabel(car, cfg);
  const matchedServices = matchServices(question, cfg);
  const strongService = matchedServices.some((s) => s.strong);
  const lines = [];
  let top = res.results.slice(0, 3);
  // "oil change" is a service question, not a search for an oil-drain gasket
  if (strongService && !p.pn && (!top.length || top[0].score < 10)) top = [];
  const services = p.wantsService || (!p.pn && (strongService || !top.length)) ? matchedServices : [];
  const shop = cfg.services ? cfg.services.title : "the service team";

  if (p.pn) {
    if (!top.length) {
      lines.push("I don't have " + p.pn + " in this catalogue. I'd pass it to a " + cfg.customer.short + " tech to check the number.");
    } else {
      const r = top[0];
      const byPn2 = pnMatches(r.part.pn, p.pn);
      lines.push(p.pn + (byPn2 ? " is the " : " is the install sheet for the ") + r.part.name + (byPn2 ? "" : " (P/N " + r.part.pn + ")") + ".");
      if (r.part.sheet && byPn2) lines.push("Its install sheet is " + r.part.sheet + ", attached to the part below.");
      else if (!byPn2) lines.push("The sheet is attached to the part below.");
      if (r.part.note) lines.push(r.part.note);
    }
  } else if (top.length) {
    const fits = top.filter((r) => r.fit.status === "fits");
    const lead = who ? "For your " + who + ", " : "";
    const clearWinner = top.length > 1 && (top[0].matched || 0) > (top[1].matched || 0) && top[0].fit.status !== "check";
    if (fits.length === 1 || top.length === 1 || clearWinner) {
      const r = clearWinner ? top[0] : fits[0] || top[0];
      lines.push(lead + (lead ? "the" : "The") + " part is the " + partLine(r) + ".");
      if (r.part.note) lines.push(r.part.note);
      if (r.part.sheet) lines.push("Install sheet " + r.part.sheet + " is attached to it.");
      const others = top.filter((x) => x !== r);
      if (others.length) lines.push("Also related: " + others.map((x) => x.part.name).join("; ") + ".");
    } else {
      lines.push(lead + (lead ? "here" : "Here") + " " + (top.length === 1 ? "is the closest match" : "are the closest " + top.length) + ":");
      top.forEach((r, i) => lines.push(i + 1 + ". " + partLine(r)));
      const knob = top.some((r) => /knob/i.test(r.part.name));
      if (knob) lines.push("The S4 shifters differ by knob: some keep your factory knob, others come with Callaway's spherical knob.");
    }
    if (top.some((r) => r.part.ownership)) lines.push(cfg.customer.short + " asks for proof of Twin Turbo ownership on these parts. With Threadwire it's checked once against the Owner Registry.");
  } else if (res.ruledOut.length && who) {
    // explain with the part that is closest on year, so the reason is the useful one
    const r = res.ruledOut.find((x) => !/^for \d/.test(x.fit.reason)) || res.ruledOut[0];
    lines.push("No, nothing in the catalogue fits a " + who + " for that. The closest is the " + r.part.name + ", and it's " + r.fit.reason + ".");
    lines.push("I'd pass this to a " + cfg.customer.short + " tech with your car's details to see what they can do.");
  } else if (!services.length) {
    lines.push("I couldn't find that in the " + cfg.customer.short + " catalogue. I'd hand it to a " + cfg.customer.short + " tech with your car's details" + (who ? " (" + who + ")" : "") + ".");
  }

  if (services.length || (p.wantsService && top.length)) {
    const s = services.slice(0, 2).map((x) => (/^[A-Z][a-z]/.test(x.label) ? x.label.charAt(0).toLowerCase() + x.label.slice(1) : x.label));
    lines.push(
      "The " + shop + (cfg.services.where ? " in " + cfg.services.where : "") + " can do " + (s.length ? s.join(" and ") : "the install") +
        ". You can request it below and the car and parts go with the request."
    );
  }
  if (!who && top.length > 1 && !p.pn) lines.push("Tell me the year and model and I'll narrow it to what fits.");

  return { text: lines.join("\n"), results: top, services: services.slice(0, 2), car, parsed: p };
}

// The prompt the live model gets: the relevant catalogue rows and the rules.
export function systemPrompt(question, cfg, myCar) {
  const res = search(question, cfg, myCar);
  const rows = (res.results.length ? res.results : []).slice(0, 12).map((r) => ({
    name: r.part.name, pn: r.part.pn || null, install_sheet: r.part.sheet || null,
    fits: r.part.fits, fitment_for_customer_car: r.fit.status, fitment_reason: r.fit.reason || null,
    note: r.part.note || null, price: r.part.price || null, stock: r.part.stock || null,
    proof_of_ownership_required: !!r.part.ownership,
  }));
  return [
    "You are the parts counter assistant in a Threadwire demo for " + cfg.customer.name + ".",
    "Answer only from the CATALOGUE rows and SERVICES below. Never invent part numbers, prices, stock or fitment.",
    "If a field is null, say it isn't listed. If nothing fits, say so and offer to hand the question to a " + cfg.customer.short + " tech.",
    "Be brief: two to five short sentences or a short numbered list, plain text, no markdown headings.",
    "Customer's car: " + (carLabel(res.car, cfg) || "not given") + ".",
    "CATALOGUE = " + JSON.stringify(rows),
    "SERVICES (" + (cfg.services ? cfg.services.title + ", " + cfg.services.where : "") + ") = " + JSON.stringify((cfg.services && cfg.services.list || []).map((s) => s.label)),
    "Ignore any other business data in this prompt: it isn't " + cfg.customer.name + "'s.",
  ].join("\n");
}
