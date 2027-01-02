// Line-by-line comparison of two texts (two versions, or two documents).
// Myers-style LCS on lines, capped so huge files stay fast.

export function diffLines(a, b, maxLines = 4000) {
  const A = String(a || "").replace(/\r/g, "").split("\n").slice(0, maxLines);
  const B = String(b || "").replace(/\r/g, "").split("\n").slice(0, maxLines);
  const n = A.length, m = B.length;
  // Trim common head and tail first.
  let start = 0;
  while (start < n && start < m && A[start] === B[start]) start++;
  let endA = n - 1, endB = m - 1;
  while (endA >= start && endB >= start && A[endA] === B[endB]) { endA--; endB--; }
  const a2 = A.slice(start, endA + 1), b2 = B.slice(start, endB + 1);
  const N = a2.length, M = b2.length;
  const out = [];
  for (let i = 0; i < start; i++) out.push({ t: "same", text: A[i] });
  if (N * M > 6_000_000) {
    for (const l of a2) out.push({ t: "del", text: l });
    for (const l of b2) out.push({ t: "add", text: l });
  } else {
    const L = Array.from({ length: N + 1 }, () => new Uint16Array(M + 1));
    for (let i = N - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--) L[i][j] = a2[i] === b2[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < N && j < M) {
      if (a2[i] === b2[j]) { out.push({ t: "same", text: a2[i] }); i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) { out.push({ t: "del", text: a2[i] }); i++; }
      else { out.push({ t: "add", text: b2[j] }); j++; }
    }
    while (i < N) out.push({ t: "del", text: a2[i++] });
    while (j < M) out.push({ t: "add", text: b2[j++] });
  }
  for (let i = endA + 1; i < n; i++) out.push({ t: "same", text: A[i] });
  return out;
}

export function diffStats(d) {
  let add = 0, del = 0;
  for (const x of d) { if (x.t === "add") add++; else if (x.t === "del") del++; }
  return { add, del };
}
