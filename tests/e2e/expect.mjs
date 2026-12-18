// A minimal assertion helper shared by the end-to-end tests.
export let failures = 0;

export function expect(label, ok, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${!ok && detail ? `  (${detail})` : ""}`);
}
